import { base64ToFloat32, downsampleTo16000, float32ToBase64PCM } from './audioUtils';
import { apiFetch } from '../../services/api';

const MIC_AUDIO_CHUNK_SAMPLES = 1024;

// IRIS voice engine for the web ERP.
//
// This is the IRIS desktop voice pipeline (Gemini Live / BidiGenerateContent)
// distilled down for the browser: mic -> 16kHz PCM -> WebSocket -> Gemini,
// and Gemini audio -> speaker, with an AnalyserNode the orb reads to pulse.
//
// The OS-control tools from the desktop app are intentionally NOT included.
// ERP tools are authenticated and executed by this school's backend.
//
class IrisVoiceService {
  constructor() {
    this.socket = null;
    this.audioContext = null;
    this.mediaStream = null;
    this.workletNode = null;
    this.analyser = null;
    this.ephemeralToken = '';
    this.isConnected = false;
    this.isMicMuted = false;

    this.nextStartTime = 0;
    this.model = '';

    this.aiResponseBuffer = '';
    this.userInputBuffer = '';

    this.rawAudioBuffer = [];
    this.rawAudioBufferLength = 0;
    this.activeAudioNodes = [];

    // Consumer callbacks (set by the React component).
    this.onOpen = null;
    this.onClose = null;
    this.onUserText = null; // (finalText) => void
    this.onAiText = null; // (finalText) => void
    this.onError = null; // (message) => void
    this.onPendingAction = null; // (pendingAction) => void  (write tools need UI confirm)
  }

  setMute(muted) {
    this.isMicMuted = muted;
  }

  stopAllAudio() {
    this.activeAudioNodes.forEach((node) => {
      try {
        node.stop();
      } catch {
        /* already stopped */
      }
      try {
        node.disconnect();
      } catch {
        /* noop */
      }
    });
    this.activeAudioNodes = [];
    this.nextStartTime = 0;
  }

  async connect() {
    this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.5;

    const audioWorkletCode = `
      class PCMProcessor extends AudioWorkletProcessor {
        process(inputs) {
          const input = inputs[0];
          if (input.length > 0) this.port.postMessage(input[0]);
          return true;
        }
      }
      registerProcessor('pcm-processor', PCMProcessor);
    `;
    const workletUrl = URL.createObjectURL(
      new Blob([audioWorkletCode], { type: 'application/javascript' })
    );
    let boot;
    try {
      [boot] = await Promise.all([
        apiFetch('/ai/assistant/voice-token', { method: 'POST' }),
        this.audioContext.audioWorklet.addModule(workletUrl),
      ]);
    } catch (error) {
      this.disconnect();
      throw error;
    } finally {
      URL.revokeObjectURL(workletUrl);
    }

    if (!boot?.systemInstruction || !Array.isArray(boot.tools) || !boot.tools.length) {
      this.disconnect();
      throw new Error('The school-specific AI voice setup is incomplete. Check AI Management and try again.');
    }
    if (!boot.token || !boot.model) {
      this.disconnect();
      throw new Error('A temporary school AI voice token could not be created.');
    }
    this.ephemeralToken = boot.token;
    this.model = boot.model;
    this.tools = boot.tools;

    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(this.ephemeralToken)}`;
    this.socket = new WebSocket(url);
    let connectionErrorReported = false;
    const reportConnectionError = (message) => {
      if (connectionErrorReported) return;
      connectionErrorReported = true;
      if (this.onError) this.onError(message);
    };

    this.socket.onopen = async () => {
      if (this.audioContext && this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }

      const voiceName =
        (typeof localStorage !== 'undefined' &&
          localStorage.getItem('iris_voice_profile') === 'FEMALE')
          ? 'Aoede'
          : 'Puck';

      const setupMsg = {
        setup: {
          model: this.model,
          systemInstruction: { parts: [{ text: boot.systemInstruction }] },
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          ...(this.tools && this.tools.length
            ? { tools: [{ functionDeclarations: this.tools }] }
            : {}),
        },
      };
      this.socket?.send(JSON.stringify(setupMsg));
    };

    this.socket.onmessage = async (event) => {
      try {
        const data = JSON.parse(
          event.data instanceof Blob ? await event.data.text() : event.data
        );
        if (data.error) {
          reportConnectionError(data.error?.message || 'Live API error');
          this.disconnect();
          return;
        }

        if (data.setupComplete && !this.isConnected) {
          this.isConnected = true;
          this.nextStartTime = 0;
          this.aiResponseBuffer = '';
          this.userInputBuffer = '';
          this.rawAudioBuffer = [];
          this.rawAudioBufferLength = 0;
          this.startMicrophone();
          if (this.onOpen) this.onOpen();
          return;
        }

        // Model requested a tool → run it against the real ERP DB and reply.
        if (data.toolCall?.functionCalls?.length) {
          await this.handleToolCalls(data.toolCall.functionCalls);
          return;
        }

        const serverContent = data.serverContent;

        if (serverContent?.interrupted) {
          this.stopAllAudio();
          this.aiResponseBuffer = '';
        }

        if (serverContent) {
          if (serverContent.modelTurn?.parts) {
            serverContent.modelTurn.parts.forEach((part) => {
              if (part.inlineData) this.scheduleAudioChunk(part.inlineData.data);
            });
          }
          if (serverContent.outputTranscription?.text) {
            this.aiResponseBuffer += serverContent.outputTranscription.text;
          }
          if (serverContent.inputTranscription?.text) {
            this.userInputBuffer += serverContent.inputTranscription.text;
          }
          if (serverContent.turnComplete || serverContent.interrupted) {
            const u = this.userInputBuffer.trim();
            const a = this.aiResponseBuffer.trim();
            if (u && this.onUserText) this.onUserText(u);
            if (a && this.onAiText) this.onAiText(a);
            this.userInputBuffer = '';
            this.aiResponseBuffer = '';
          }
        }
      } catch {
        /* ignore malformed frames */
      }
    };

    this.socket.onerror = () => {
      reportConnectionError('WebSocket error — check the temporary token and network connection.');
    };
    this.socket.onclose = (event) => {
      const wasConnected = this.isConnected;
      this.disconnect();
      const state = wasConnected
        ? 'Live voice connection ended'
        : 'Live voice setup closed before it was ready';
      reportConnectionError(event.reason || `${state} (code ${event.code}).`);
    };
  }

  // Execute each tool the model asked for against the ERP backend, then send
  // the results back so the model can speak a grounded answer. Write tools
  // (collect_fee, send_notice) are NOT executed here — they surface an on-screen
  // confirmation card (same as the text assistant) and the admin taps Confirm.
  async handleToolCalls(functionCalls) {
    const responses = [];
    for (const fc of functionCalls) {
      let result;
      try {
        const r = await apiFetch('/ai/assistant/voice-tool', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: fc.name, args: fc.args || {} }),
        });
        if (r?.pendingAction) {
          if (this.onPendingAction) this.onPendingAction(r.pendingAction);
          result = {
            status: 'prepared',
            note: 'Prepared and shown on screen for the admin to confirm. Do NOT claim it is done; ask them to tap Confirm.',
          };
        } else if (r?.error) {
          result = { error: r.error };
        } else {
          result = r?.result ?? {};
        }
      } catch (error) {
        result = { error: error?.message || 'ERP tool call failed.' };
      }
      responses.push({ id: fc.id, name: fc.name, response: { result } });
    }
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
    }
  }

  // Send a typed message into the same live session (text -> voice reply).
  sendText(text) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(
      JSON.stringify({
        realtimeInput: { text },
      })
    );
  }

  async startMicrophone() {
    if (!this.audioContext) return;
    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 16000 },
      });
      const source = this.audioContext.createMediaStreamSource(this.mediaStream);
      const inputSampleRate = this.audioContext.sampleRate;
      this.workletNode = new AudioWorkletNode(this.audioContext, 'pcm-processor');

      this.workletNode.port.onmessage = (event) => {
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN || this.isMicMuted) return;
        const inputData = event.data;
        this.rawAudioBuffer.push(inputData);
        this.rawAudioBufferLength += inputData.length;

        const requiredRawSamples = Math.floor(
          MIC_AUDIO_CHUNK_SAMPLES * (inputSampleRate / 16000)
        );
        if (this.rawAudioBufferLength >= requiredRawSamples) {
          const combined = new Float32Array(this.rawAudioBufferLength);
          let offset = 0;
          for (const buf of this.rawAudioBuffer) {
            combined.set(buf, offset);
            offset += buf.length;
          }
          this.rawAudioBuffer = [];
          this.rawAudioBufferLength = 0;

          const downsampled = downsampleTo16000(combined, inputSampleRate);
          const base64Audio = float32ToBase64PCM(downsampled);
          this.socket.send(
            JSON.stringify({
              realtimeInput: {
                audio: { mimeType: 'audio/pcm;rate=16000', data: base64Audio },
              },
            })
          );
        }
      };

      source.connect(this.workletNode);
      this.workletNode.connect(this.audioContext.destination);
    } catch {
      if (this.onError) this.onError('Microphone access denied or unavailable.');
    }
  }

  scheduleAudioChunk(base64Audio) {
    if (!this.audioContext || !this.analyser) return;
    const float32Data = base64ToFloat32(base64Audio);
    const buffer = this.audioContext.createBuffer(1, float32Data.length, 24000);
    buffer.getChannelData(0).set(float32Data);

    const source = this.audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    this.analyser.connect(this.audioContext.destination);

    const currentTime = this.audioContext.currentTime;
    if (this.nextStartTime < currentTime) this.nextStartTime = currentTime + 0.05;
    source.start(this.nextStartTime);
    this.nextStartTime += buffer.duration;

    this.activeAudioNodes.push(source);
    source.onended = () => {
      this.activeAudioNodes = this.activeAudioNodes.filter((n) => n !== source);
    };
  }

  disconnect() {
    const wasConnected = this.isConnected;
    this.isConnected = false;
    this.ephemeralToken = '';
    this.model = '';
    this.stopAllAudio();

    if (this.socket) {
      try {
        this.socket.onclose = null;
        this.socket.close();
      } catch {
        /* noop */
      }
      this.socket = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {
        /* noop */
      }
      this.workletNode = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        /* noop */
      }
      this.analyser = null;
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch {
        /* noop */
      }
      this.audioContext = null;
    }
    if (wasConnected && this.onClose) this.onClose();
  }
}

export const irisVoice = new IrisVoiceService();
export default irisVoice;
