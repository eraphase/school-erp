import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { requireOptionalNativeModule } from "expo";
import * as Speech from "expo-speech";

import { apiRequest } from "../../../api/apiClient";
import PageHeader from "../../../components/cards/PageHeader";

const ExpoSpeechRecognitionModule = requireOptionalNativeModule("ExpoSpeechRecognition");
const createConversationId = () => `ai-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const nowTime = () =>
  new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
function createMessage(sender, payload = {}) {
  return {
    id: `${sender}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    sender,
    timestamp: nowTime(),
    ...payload,
  };
}

function initialMessage(schoolName) {
  return createMessage("ai", {
    text: `Namaste. Main ${schoolName || "aapke school"} ki AI assistant hoon. ERP records ke baare mein poochhein, ya koi general sawaal karein.`,
    elements: [],
    actions: [],
    isGreeting: true,
  });
}

function formatCurrency(value) {
  return `Rs. ${Math.round(Number(value || 0)).toLocaleString("en-IN")}`;
}

function shouldEndCall(text) {
  return /(\bend call\b|\bstop call\b|\bhang up\b|call\s*(band|bund|बंद)|बात\s*बंद|कॉल\s*बंद)/i.test(
    String(text || "")
  );
}

export default function AiAssistantScreen({ user }) {
  const schoolName = user?.schoolName || user?.school?.name || "School";
  const [config, setConfig] = useState(null);
  const [messages, setMessages] = useState(() => [initialMessage(schoolName)]);
  const [input, setInput] = useState("");
  const [studentQuery, setStudentQuery] = useState("");
  const [sending, setSending] = useState(false);
  const [searchingStudent, setSearchingStudent] = useState(false);
  const [error, setError] = useState("");
  const [pendingAction, setPendingAction] = useState(null);
  const [actionWorking, setActionWorking] = useState(false);
  const [isCallActive, setIsCallActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);

  const chatRef = useRef(null);
  const conversationIdRef = useRef(createConversationId());
  const messagesRef = useRef(messages);
  const pendingActionRef = useRef(null);
  const callActiveRef = useRef(false);
  const sendingRef = useRef(false);
  const speakingRef = useRef(false);
  const mutedRef = useRef(false);
  const micMutedRef = useRef(false);
  const resultHandledRef = useRef(false);
  const sendPromptRef = useRef(null);
  const startListeningRef = useRef(null);
  const endVoiceCallRef = useRef(null);
  const restartTimerRef = useRef(null);
  const [pulse] = useState(() => new Animated.Value(1));

  const appendMessage = useCallback((message) => {
    setMessages((current) => {
      const next = [...current, message];
      messagesRef.current = next;
      return next;
    });
    requestAnimationFrame(() => chatRef.current?.scrollToEnd({ animated: true }));
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest("/ai/config")
      .then((payload) => {
        if (!active) return;
        setConfig(payload);
        setMessages((current) => {
          if (current.length !== 1 || !current[0].isGreeting) return current;
          const next = [initialMessage(payload.schoolName || schoolName)];
          messagesRef.current = next;
          return next;
        });
      })
      .catch((configError) => {
        if (active) setError(`Assistant settings could not be loaded: ${configError.message}`);
      });

    return () => {
      active = false;
      callActiveRef.current = false;
      clearTimeout(restartTimerRef.current);
      ExpoSpeechRecognitionModule?.stop();
      Speech.stop();
    };
  }, [schoolName]);

  useEffect(() => {
    if (!isCallActive) return undefined;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.12, duration: 950, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 950, useNativeDriver: true }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [isCallActive, pulse]);

  useEffect(() => {
    if (!ExpoSpeechRecognitionModule) return undefined;

    const startSubscription = ExpoSpeechRecognitionModule.addListener("start", () => {
      resultHandledRef.current = false;
      setIsListening(true);
    });
    const endSubscription = ExpoSpeechRecognitionModule.addListener("end", () => {
      setIsListening(false);
      if (
        !callActiveRef.current ||
        micMutedRef.current ||
        sendingRef.current ||
        speakingRef.current ||
        pendingActionRef.current
      ) {
        return;
      }
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = setTimeout(() => startListeningRef.current?.(), 550);
    });
    const resultSubscription = ExpoSpeechRecognitionModule.addListener("result", (event) => {
      const transcript = String(event.results?.[0]?.transcript || "").trim();
      if (!transcript) return;
      if (!event.isFinal) return;
      if (resultHandledRef.current) return;
      resultHandledRef.current = true;
      if (shouldEndCall(transcript)) {
        endVoiceCallRef.current?.();
        return;
      }
      sendPromptRef.current?.(transcript, { fromVoice: true });
    });
    const errorSubscription = ExpoSpeechRecognitionModule.addListener("error", (event) => {
      setIsListening(false);
      const message = event.message || event.error || "Microphone input failed.";
      setError(`Voice input: ${message}`);
      if (["not-allowed", "service-not-allowed", "language-not-supported"].includes(event.error)) {
        callActiveRef.current = false;
        setIsCallActive(false);
      }
    });

    return () => {
      startSubscription.remove();
      endSubscription.remove();
      resultSubscription.remove();
      errorSubscription.remove();
    };
  }, []);

  const pendingActionRefUpdate = (action) => {
    pendingActionRef.current = action;
    setPendingAction(action);
  };

  const startListening = useCallback(async () => {
    if (
      !callActiveRef.current ||
      micMutedRef.current ||
      sendingRef.current ||
      speakingRef.current ||
      pendingActionRef.current
    ) {
      return;
    }

    try {
      if (!ExpoSpeechRecognitionModule?.isRecognitionAvailable()) {
        throw new Error("Voice chat needs the speech-recognition module. Rebuild and install the app to enable it.");
      }
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Microphone and speech recognition permissions are required.");
      }
      if (
        callActiveRef.current &&
        !micMutedRef.current &&
        !sendingRef.current &&
        !speakingRef.current &&
        !pendingActionRef.current
      ) {
        ExpoSpeechRecognitionModule.start({
          lang: "en-IN",
          interimResults: false,
          continuous: false,
          addsPunctuation: true,
          androidAudioFocus: true,
          iosTaskHint: "dictation",
        });
      }
    } catch (voiceError) {
      setError(`Voice input could not start: ${voiceError.message}`);
      callActiveRef.current = false;
      setIsCallActive(false);
      setIsListening(false);
    }
  }, []);
  const speakReply = useCallback((text) => {
    if (!text || mutedRef.current) return Promise.resolve();
    speakingRef.current = true;
    setIsSpeaking(true);

    return new Promise((resolve) => {
      let completed = false;
      const finish = () => {
        if (completed) return;
        completed = true;
        speakingRef.current = false;
        setIsSpeaking(false);
        resolve();
      };

      try {
        Speech.speak(text, {
          language: /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN",
          rate: 0.95,
          onDone: finish,
          onStopped: finish,
          onError: (speechError) => {
            setError(`Voice reply failed: ${speechError?.message || "Speech could not be played."}`);
            finish();
          },
        });
      } catch (speechError) {
        setError(`Voice reply failed: ${speechError.message}`);
        finish();
      }
    });
  }, []);

  const sendPrompt = useCallback(async (value, { fromVoice = false } = {}) => {
    const message = String(value || "").trim();
    if (!message || sendingRef.current) return;

    sendingRef.current = true;
    setSending(true);
    setError("");
    setInput("");
    const history = messagesRef.current
      .filter((item) => !item.isGreeting)
      .slice(-4)
      .map((item) => ({ sender: item.sender, text: item.text }));
    appendMessage(createMessage("user", { text: message, elements: [], actions: [] }));

    let replyText = "";
    let hasActions = false;
    try {
      const payload = await apiRequest("/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          message,
          provider: config?.defaultProvider || "",
          conversationId: conversationIdRef.current,
          history,
        }),
      });
      replyText = String(payload?.text || "I couldn't find a response for that question.");
      const actions = Array.isArray(payload?.actions) ? payload.actions : [];
      hasActions = actions.length > 0;
      appendMessage(createMessage("ai", {
        text: replyText,
        provider: payload?.provider || "",
        elements: Array.isArray(payload?.elements) ? payload.elements : [],
        actions,
      }));

      if (fromVoice && callActiveRef.current) {
        await speakReply(replyText);
        if (hasActions) endVoiceCallRef.current?.(false);
      }
    } catch (requestError) {
      const failure = `I could not complete that request: ${requestError.message}`;
      setError(requestError.message);
      appendMessage(createMessage("ai", { text: failure, error: true, elements: [], actions: [] }));
      if (fromVoice && callActiveRef.current) await speakReply(failure);
    } finally {
      sendingRef.current = false;
      setSending(false);
      if (
        fromVoice &&
        callActiveRef.current &&
        !speakingRef.current &&
        !pendingActionRef.current &&
        !hasActions &&
        !micMutedRef.current
      ) {
        startListeningRef.current?.();
      }
    }
  }, [appendMessage, config, speakReply]);
  const endVoiceCall = useCallback((addMessage = true) => {
    callActiveRef.current = false;
    setIsCallActive(false);
    setIsListening(false);
    setIsSpeaking(false);
    speakingRef.current = false;
    clearTimeout(restartTimerRef.current);
    ExpoSpeechRecognitionModule?.stop();
    Speech.stop();
    if (addMessage) {
      appendMessage(createMessage("ai", { text: "Voice call ended.", elements: [], actions: [] }));
    }
  }, [appendMessage]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  useEffect(() => {
    sendPromptRef.current = sendPrompt;
  }, [sendPrompt]);

  useEffect(() => {
    endVoiceCallRef.current = endVoiceCall;
  }, [endVoiceCall]);

  async function startVoiceCall() {
    setError("");
    if (!ExpoSpeechRecognitionModule?.isRecognitionAvailable()) {
      setError("Voice chat needs the speech-recognition module. Rebuild and install the app to enable it.");
      return;
    }
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        setError("Microphone and speech recognition permissions are required to start a voice chat.");
        return;
      }
      callActiveRef.current = true;
      micMutedRef.current = false;
      setIsMicMuted(false);
      setIsCallActive(true);
      startListeningRef.current?.();
    } catch (voiceError) {
      setError(`Voice input could not start: ${voiceError.message}`);
    }
  }

  function toggleMic() {
    const nextMuted = !micMutedRef.current;
    micMutedRef.current = nextMuted;
    setIsMicMuted(nextMuted);
    if (nextMuted) {
      ExpoSpeechRecognitionModule?.stop();
      setIsListening(false);
    } else {
      startListeningRef.current?.();
    }
  }

  function toggleSpeaker() {
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    if (nextMuted && speakingRef.current) {
      Speech.stop();
      speakingRef.current = false;
      setIsSpeaking(false);
    }
  }

  async function searchStudent() {
    const query = studentQuery.trim();
    if (!query || searchingStudent) return;
    setSearchingStudent(true);
    setError("");
    try {
      const payload = await apiRequest("/ai/student-details", {
        method: "POST",
        body: JSON.stringify({ query }),
      });
      const student = payload?.student?.profile || {};
      const finance = payload?.student?.finance || {};
      const attendance = payload?.student?.attendance || {};
      appendMessage(createMessage("ai", {
        text: `Student profile loaded for ${student.name || student.displayName || query}.`,
        elements: [
          { type: "student-card", student },
          {
            type: "chart",
            title: "Fee Summary",
            data: [
              { name: "Assigned", value: finance.assignedFees || 0 },
              { name: "Paid", value: finance.paidFees || 0 },
              { name: "Pending", value: finance.pendingFees || 0 },
            ],
          },
          {
            type: "chart",
            title: "Attendance",
            data: [
              { name: "Present", value: attendance.attendancePercentage || 0 },
              { name: "Absent / unmarked", value: Math.max(0, 100 - (attendance.attendancePercentage || 0)) },
            ],
          },
        ],
        actions: [],
      }));
      setStudentQuery("");
    } catch (searchError) {
      setError(`Student search failed: ${searchError.message}`);
    } finally {
      setSearchingStudent(false);
    }
  }

  async function confirmAction() {
    if (!pendingAction || actionWorking) return;
    setActionWorking(true);
    setError("");
    try {
      const payload = await apiRequest("/ai/actions/execute", {
        method: "POST",
        body: JSON.stringify({
          action: pendingAction.type,
          payload: pendingAction.payload || {},
          confirmed: true,
        }),
      });
      const result = payload?.result || {};
      const receipt = result.receipt || result.result?.receipt;
      let text = "Action completed successfully.";
      if (pendingAction.type === "finance_payment" && receipt) {
        text = `Payment recorded successfully. Receipt ${receipt.receiptNo} is ready.`;
      } else if (pendingAction.type === "finance_ledger_charge") {
        text = `Ledger updated successfully. Pending fees are now ${formatCurrency(result.student?.pendingFees)}.`;
      } else if (pendingAction.type === "undo_last_ai_action") {
        text = `Undo completed. Reverted ${result.undoneAction || "the selected AI action"}.`;
      }
      appendMessage(createMessage("ai", {
        text,
        elements: [],
        actions: payload?.undoAction ? [payload.undoAction] : [],
        result,
      }));
      pendingActionRefUpdate(null);
    } catch (actionError) {
      setError(`The action could not be completed: ${actionError.message}`);
    } finally {
      setActionWorking(false);
    }
  }

  function cancelAction() {
    pendingActionRefUpdate(null);
    appendMessage(createMessage("ai", { text: "Okay, cancelled. Anything else?", elements: [], actions: [] }));
  }

  function resetConversation() {
    if (callActiveRef.current) endVoiceCall(false);
    conversationIdRef.current = createConversationId();
    const freshMessages = [initialMessage(config?.schoolName || schoolName)];
    messagesRef.current = freshMessages;
    setMessages(freshMessages);
    setPendingAction(null);
    pendingActionRef.current = null;
    setInput("");
    setError("");
  }

  const pageSchoolName = config?.schoolName || schoolName;

  if (isCallActive) {
    return (
      <VoiceCallScreen
        name={user?.name || user?.displayName || "Admin"}
        listening={isListening}
        speaking={isSpeaking}
        micMuted={isMicMuted}
        speakerMuted={isMuted}
        error={error}
        pulse={pulse}
        onEnd={() => endVoiceCall()}
        onToggleMic={toggleMic}
        onToggleSpeaker={toggleSpeaker}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <PageHeader title={pageSchoolName} />
      <KeyboardAvoidingView
        style={styles.keyboardBody}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
      >
        <View style={styles.assistantHeader}>
          <View style={styles.assistantTitleRow}>
            <View style={styles.botIcon}>
              <Ionicons name="sparkles" size={20} color="#FFFFFF" />
            </View>
            <View style={styles.assistantTitleContent}>
              <Text style={styles.assistantTitle}>AI Assistant</Text>
              <Text style={styles.assistantSubtitle}>
                Ask about school records or chat with your assistant.
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Reset conversation"
              onPress={resetConversation}
              style={styles.resetButton}
            >
              <Ionicons name="refresh-outline" size={19} color="#334155" />
            </TouchableOpacity>
          </View>
          <View style={styles.providerRow}>
            {["gemini", "groq"].map((provider) => {
              const ready = Boolean(config?.providers?.[provider]);
              return (
                <View key={provider} style={[styles.providerBadge, ready ? styles.providerReady : styles.providerMissing]}>
                  <View style={[styles.providerDot, ready ? styles.providerDotReady : styles.providerDotMissing]} />
                  <Text style={[styles.providerText, ready ? styles.providerTextReady : styles.providerTextMissing]}>
                    {provider.toUpperCase()} · {ready ? "READY" : "OFF"}
                  </Text>
                </View>
              );
            })}
            <Text style={styles.roleBadge}>ROLE · {String(config?.role || user?.role || "ADMIN").toUpperCase()}</Text>
          </View>
          <Text style={styles.assistantRules}>
            ERP answers stay school-scoped · sensitive actions always need your confirmation.
          </Text>
        </View>

        <View style={styles.studentSearch}>
          <View style={styles.searchLabelRow}>
            <Ionicons name="search-outline" size={16} color="#1D4ED8" />
            <Text style={styles.searchLabel}>Student Search</Text>
          </View>
          <View style={styles.searchInputRow}>
            <TextInput
              value={studentQuery}
              onChangeText={setStudentQuery}
              onSubmitEditing={searchStudent}
              returnKeyType="search"
              placeholder="Admission number, name, class..."
              placeholderTextColor="#94A3B8"
              style={styles.searchInput}
            />
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Search student"
              disabled={!studentQuery.trim() || searchingStudent}
              onPress={searchStudent}
              style={[styles.searchButton, (!studentQuery.trim() || searchingStudent) && styles.buttonDisabled]}
            >
              {searchingStudent ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {!!error && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={17} color="#B91C1C" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <View style={styles.conversationCard}>
          <View style={styles.conversationHeader}>
            <View style={styles.conversationTitleRow}>
              <Ionicons name="chatbubbles-outline" size={18} color="#1D4ED8" />
              <Text style={styles.conversationTitle}>Conversation</Text>
            </View>
            <Text style={styles.conversationCaption}>Live school ERP context</Text>
          </View>

          <ScrollView
            ref={chatRef}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => chatRef.current?.scrollToEnd({ animated: true })}
          >
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                onSelectAction={pendingActionRefUpdate}
              />
            ))}
            {sending && (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#2563EB" />
                <Text style={styles.loadingText}>Assistant is thinking…</Text>
              </View>
            )}
          </ScrollView>

          {pendingAction && (
            <View style={styles.confirmCard}>
              <View style={styles.confirmTextGroup}>
                <Ionicons name="warning-outline" size={18} color="#1D4ED8" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.confirmTitle}>Confirm this ERP action</Text>
                  <Text style={styles.confirmDescription}>
                    {pendingAction.label || pendingAction.type} will be recorded in the audit log.
                  </Text>
                </View>
              </View>
              <View style={styles.confirmButtons}>
                <TouchableOpacity onPress={cancelAction} disabled={actionWorking} style={styles.cancelButton}>
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={confirmAction} disabled={actionWorking} style={styles.confirmButton}>
                  {actionWorking ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.confirmButtonText}>Confirm</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        <View style={styles.composer}>
          <View style={styles.composerInputRow}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder="Ask your school ERP assistant..."
              placeholderTextColor="#94A3B8"
              multiline
              editable={!sending}
              onSubmitEditing={() => sendPrompt(input)}
              style={styles.composerInput}
            />
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Send message"
              disabled={!input.trim() || sending}
              onPress={() => sendPrompt(input)}
              style={[styles.sendButton, (!input.trim() || sending) && styles.buttonDisabled]}
            >
              <Ionicons name="send" size={17} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Start voice assistant"
            onPress={startVoiceCall}
            style={styles.voiceStartButton}
          >
            <Ionicons name="call-outline" size={18} color="#FFFFFF" />
            <Text style={styles.voiceStartText}>Talk to AI Assistant</Text>
            <View style={styles.voiceStartDot} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function MessageBubble({ message, onSelectAction }) {
  const isAi = message.sender === "ai";
  return (
    <View style={[styles.messageRow, isAi ? styles.messageRowAi : styles.messageRowUser]}>
      <View style={[styles.messageBody, isAi ? styles.messageBodyAi : styles.messageBodyUser]}>
        <View style={[styles.messageBubble, isAi ? styles.messageBubbleAi : styles.messageBubbleUser]}>
          <Text style={[styles.messageText, isAi ? styles.messageTextAi : styles.messageTextUser]}>
            {message.text}
          </Text>
          {!!message.provider && (
            <Text style={styles.messageProvider}>{message.provider.replace(/-/g, " ")}</Text>
          )}
        </View>
        {Array.isArray(message.elements) && message.elements.map((element, index) => (
          <AssistantElement key={`${element.title || element.type}-${index}`} element={element} />
        ))}
        {Array.isArray(message.actions) && message.actions.map((action) => (
          <TouchableOpacity
            key={action.id || action.type}
            onPress={() => onSelectAction(action)}
            style={styles.actionButton}
          >
            <Ionicons name="checkmark-circle-outline" size={16} color="#FFFFFF" />
            <Text numberOfLines={2} style={styles.actionButtonText}>{action.label || action.type}</Text>
          </TouchableOpacity>
        ))}
        <Text style={styles.messageTimestamp}>{message.timestamp}</Text>
      </View>
    </View>
  );
}

function AssistantElement({ element }) {
  if (element.type === "student-card") {
    const student = element.student || {};
    return (
      <View style={styles.elementCard}>
        <Text style={styles.elementEyebrow}>STUDENT PROFILE</Text>
        <Text style={styles.elementTitle}>{student.name || student.displayName || "Student"}</Text>
        <Text style={styles.elementSubtitle}>
          {student.className || student.class || "Class not set"} · Admission {student.admissionNumber || "—"}
        </Text>
        {[
          ["Father", student.fatherName],
          ["Mother", student.motherName],
          ["Mobile", student.guardianPhone],
          ["Email", student.guardianEmail],
        ].filter(([, value]) => value).map(([label, value]) => (
          <View key={label} style={styles.elementDetailRow}>
            <Text style={styles.elementDetailLabel}>{label}</Text>
            <Text numberOfLines={1} style={styles.elementDetailValue}>{String(value)}</Text>
          </View>
        ))}
      </View>
    );
  }

  if (element.type === "chart" && Array.isArray(element.data)) {
    const maximum = Math.max(1, ...element.data.map((item) => Number(item.value) || 0));
    return (
      <View style={styles.elementCard}>
        <Text style={styles.elementTitle}>{element.title || "Summary"}</Text>
        {element.data.map((item) => (
          <View key={item.name} style={styles.chartRow}>
            <Text numberOfLines={1} style={styles.chartLabel}>{item.name}</Text>
            <View style={styles.chartTrack}>
              <View style={[styles.chartBar, { width: `${Math.max(4, ((Number(item.value) || 0) / maximum) * 100)}%` }]} />
            </View>
            <Text style={styles.chartValue}>
              {Number(item.value) > 999 ? formatCurrency(item.value) : String(item.value ?? 0)}
            </Text>
          </View>
        ))}
      </View>
    );
  }

  if (element.type === "table" && Array.isArray(element.rows)) {
    const columns = element.rows.length ? Object.keys(element.rows[0]).slice(0, 4) : [];
    return (
      <View style={styles.elementCard}>
        <Text style={styles.elementTitle}>{element.title || "Records"}</Text>
        {element.rows.slice(0, 5).map((row, index) => (
          <View key={`${element.title}-${index}`} style={styles.tableRow}>
            {columns.slice(0, 2).map((column) => (
              <Text key={column} numberOfLines={1} style={styles.tableCell}>
                {String(row[column] ?? "—")}
              </Text>
            ))}
          </View>
        ))}
        {!element.rows.length && <Text style={styles.elementSubtitle}>No records found.</Text>}
      </View>
    );
  }

  return null;
}

function VoiceCallScreen({
  name,
  listening,
  speaking,
  micMuted,
  speakerMuted,
  error,
  pulse,
  onEnd,
  onToggleMic,
  onToggleSpeaker,
}) {
  const firstName = String(name || "Admin").trim().split(/\s+/)[0] || "Admin";
  const status = speaking ? "AI Assistant is speaking" : listening ? "Listening…" : "Thinking…";
  const orbColors = speaking
    ? ["#1D4ED8", "#2563EB", "#60A5FA"]
    : ["#111827", "#1D4ED8", "#60A5FA"];

  return (
    <View style={styles.callScreen}>
      <View style={styles.callHeader}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="End voice session"
          onPress={onEnd}
          style={styles.callBackButton}
        >
          <Ionicons name="chevron-down" size={24} color="#1D4ED8" />
        </TouchableOpacity>
        <View style={styles.callHeaderText}>
          <Text style={styles.callHeaderTitle}>AI Assistant</Text>
          <Text style={styles.callHeaderSubtitle}>School ERP voice chat</Text>
        </View>
        <View style={styles.callLiveBadge}>
          <View style={styles.callLiveDot} />
          <Text style={styles.callLiveText}>LIVE</Text>
        </View>
      </View>

      <View style={styles.callCenter}>
        <Animated.View
          style={[
            styles.orbHalo,
            {
              opacity: pulse.interpolate({ inputRange: [1, 1.12], outputRange: [0.28, 0.08] }),
              transform: [{ scale: pulse }],
            },
          ]}
        />
        <Animated.View style={[styles.orbShell, { transform: [{ scale: pulse }] }]}>
          <LinearGradient
            colors={orbColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.orbGradient}
          >
            <View style={styles.orbCore}>
              <Ionicons name="sparkles" size={44} color={speaking ? "#D1FAE5" : "#DBEAFE"} />
            </View>
          </LinearGradient>
        </Animated.View>
        <Text style={styles.callGreeting}>Hey, {firstName}</Text>
        <Text style={styles.callStatus}>{status}</Text>
        {!!error && <Text style={styles.callError}>{error}</Text>}
      </View>

      <View style={styles.callControlsDock}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={speakerMuted ? "Unmute assistant" : "Mute assistant"}
          onPress={onToggleSpeaker}
          style={styles.callSideControl}
        >
          <Ionicons name={speakerMuted ? "volume-mute-outline" : "volume-high-outline"} size={22} color="#1D4ED8" />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="End voice call"
          onPress={onEnd}
          style={styles.callEndButton}
        >
          <Ionicons name="call" size={24} color="#FFFFFF" style={{ transform: [{ rotate: "135deg" }] }} />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={micMuted ? "Unmute microphone" : "Mute microphone"}
          onPress={onToggleMic}
          style={[styles.callSideControl, micMuted ? styles.callMutedControl : styles.callMicControl]}
        >
          <Ionicons name={micMuted ? "mic-off-outline" : "mic-outline"} size={22} color={micMuted ? "#B91C1C" : "#1D4ED8"} />
        </TouchableOpacity>
      </View>
      <Text style={styles.callFooter}>Tap the microphone to mute or unmute</Text>
    </View>
  );
}

const styles = {
  screen: { flex: 1, backgroundColor: "#FFFFFF" },
  keyboardBody: { flex: 1, paddingHorizontal: 14, paddingBottom: 12 },
  assistantHeader: {
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  assistantTitleRow: { flexDirection: "row", alignItems: "center" },
  botIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: "#17191B",
  },
  assistantTitleContent: { flex: 1, minWidth: 0, marginLeft: 10 },
  assistantTitle: { color: "#0F172A", fontSize: 14, fontWeight: "800" },
  assistantSubtitle: { marginTop: 3, color: "#64748B", fontSize: 10 },
  resetButton: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  providerRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 11 },
  providerBadge: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingVertical: 5, borderRadius: 10, borderWidth: 1 },
  providerReady: { borderColor: "#BBF7D0", backgroundColor: "#F0FDF4" },
  providerMissing: { borderColor: "#FDE68A", backgroundColor: "#FFFBEB" },
  providerDot: { width: 6, height: 6, borderRadius: 3, marginRight: 5 },
  providerDotReady: { backgroundColor: "#16A34A" },
  providerDotMissing: { backgroundColor: "#D97706" },
  providerText: { fontSize: 8, fontWeight: "800", letterSpacing: 0.2 },
  providerTextReady: { color: "#15803D" },
  providerTextMissing: { color: "#B45309" },
  roleBadge: { color: "#475569", fontSize: 8, fontWeight: "800", letterSpacing: 0.2 },
  assistantRules: { marginTop: 9, color: "#64748B", fontSize: 9, lineHeight: 14 },
  studentSearch: {
    marginTop: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  searchLabelRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  searchLabel: { marginLeft: 6, color: "#334155", fontSize: 10, fontWeight: "800" },
  searchInputRow: { flexDirection: "row", alignItems: "center" },
  searchInput: { flex: 1, minWidth: 0, height: 37, paddingHorizontal: 10, borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 10, backgroundColor: "#FFFFFF", color: "#0F172A", fontSize: 11 },
  searchButton: { width: 37, height: 37, alignItems: "center", justifyContent: "center", marginLeft: 7, borderRadius: 10, backgroundColor: "#1D4ED8" },
  buttonDisabled: { opacity: 0.45 },
  errorBanner: { flexDirection: "row", alignItems: "center", marginTop: 8, padding: 9, borderRadius: 12, borderWidth: 1, borderColor: "#FECACA", backgroundColor: "#FEF2F2" },
  errorText: { flex: 1, marginLeft: 6, color: "#B91C1C", fontSize: 10, lineHeight: 14 },
  conversationCard: { flex: 1, minHeight: 140, marginTop: 9, overflow: "hidden", borderRadius: 18, borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#FFFFFF" },
  conversationHeader: { paddingHorizontal: 13, paddingTop: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
  conversationTitleRow: { flexDirection: "row", alignItems: "center" },
  conversationTitle: { marginLeft: 7, color: "#0F172A", fontSize: 12, fontWeight: "800" },
  conversationCaption: { marginTop: 3, marginLeft: 25, color: "#64748B", fontSize: 9 },
  chatScroll: { flex: 1 },
  chatContent: { paddingHorizontal: 11, paddingVertical: 12 },
  messageRow: { flexDirection: "row", marginBottom: 12 },
  messageRowAi: { justifyContent: "flex-start" },
  messageRowUser: { justifyContent: "flex-end" },
  messageBody: { maxWidth: "92%", minWidth: 64 },
  messageBodyAi: { alignItems: "flex-start" },
  messageBodyUser: { alignItems: "flex-end" },
  messageBubble: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 15, borderWidth: 1 },
  messageBubbleAi: { borderColor: "#E2E8F0", borderBottomLeftRadius: 4, backgroundColor: "#F8FAFC" },
  messageBubbleUser: { borderColor: "#1D4ED8", borderBottomRightRadius: 4, backgroundColor: "#1D4ED8" },
  messageText: { fontSize: 12, lineHeight: 18 },
  messageTextAi: { color: "#1E293B", fontWeight: "500" },
  messageTextUser: { color: "#FFFFFF", fontWeight: "600" },
  messageProvider: { marginTop: 6, color: "#64748B", fontSize: 8, fontWeight: "800", textTransform: "uppercase" },
  messageTimestamp: { marginTop: 4, paddingHorizontal: 3, color: "#94A3B8", fontSize: 8 },
  loadingRow: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  loadingText: { marginLeft: 8, color: "#64748B", fontSize: 10, fontWeight: "600" },
  elementCard: { width: "100%", marginTop: 7, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#FFFFFF" },
  elementEyebrow: { color: "#64748B", fontSize: 8, fontWeight: "800", letterSpacing: 0.8 },
  elementTitle: { marginTop: 2, color: "#0F172A", fontSize: 11, fontWeight: "800" },
  elementSubtitle: { marginTop: 4, color: "#64748B", fontSize: 9 },
  elementDetailRow: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginTop: 6 },
  elementDetailLabel: { color: "#64748B", fontSize: 9 },
  elementDetailValue: { flex: 1, color: "#334155", fontSize: 9, fontWeight: "600", textAlign: "right" },
  chartRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  chartLabel: { width: 74, color: "#475569", fontSize: 8 },
  chartTrack: { flex: 1, height: 7, overflow: "hidden", borderRadius: 4, backgroundColor: "#E2E8F0" },
  chartBar: { height: "100%", borderRadius: 4, backgroundColor: "#2563EB" },
  chartValue: { minWidth: 42, color: "#0F172A", fontSize: 8, fontWeight: "700", textAlign: "right" },
  tableRow: { flexDirection: "row", gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
  tableCell: { flex: 1, color: "#334155", fontSize: 8 },
  actionButton: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, marginTop: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: "#17191B" },
  actionButtonText: { maxWidth: 220, color: "#FFFFFF", fontSize: 9, fontWeight: "700" },
  confirmCard: { padding: 10, borderTopWidth: 1, borderTopColor: "#DBEAFE", backgroundColor: "#EFF6FF" },
  confirmTextGroup: { flexDirection: "row", alignItems: "flex-start", gap: 7 },
  confirmTitle: { color: "#0F172A", fontSize: 10, fontWeight: "800" },
  confirmDescription: { marginTop: 3, color: "#475569", fontSize: 9, lineHeight: 13 },
  confirmButtons: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 9 },
  cancelButton: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: "#CBD5E1", backgroundColor: "#FFFFFF" },
  cancelButtonText: { color: "#334155", fontSize: 10, fontWeight: "700" },
  confirmButton: { minWidth: 84, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, backgroundColor: "#1D4ED8" },
  confirmButtonText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
  composer: { marginTop: 9, padding: 9, borderRadius: 16, borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#FFFFFF" },
  composerInputRow: { flexDirection: "row", alignItems: "flex-end" },
  composerInput: { flex: 1, minHeight: 40, maxHeight: 92, paddingHorizontal: 11, paddingVertical: 9, borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 11, backgroundColor: "#FFFFFF", color: "#0F172A", fontSize: 11 },
  sendButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center", marginLeft: 8, borderRadius: 12, backgroundColor: "#1D4ED8" },
  voiceStartButton: { minHeight: 41, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8, borderRadius: 12, backgroundColor: "#1D4ED8" },
  voiceStartText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  voiceStartDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#60A5FA" },
  callScreen: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingTop: 54, paddingBottom: 35, paddingHorizontal: 24, backgroundColor: "#FFFFFF" },
  callHeader: { width: "100%", flexDirection: "row", alignItems: "center" },
  callBackButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 21, backgroundColor: "#EFF6FF", borderWidth: 1, borderColor: "#BFDBFE" },
  callHeaderText: { flex: 1, marginLeft: 12 },
  callHeaderTitle: { color: "#111827", fontSize: 14, fontWeight: "800" },
  callHeaderSubtitle: { marginTop: 3, color: "#64748B", fontSize: 10 },
  callLiveBadge: { flexDirection: "row", alignItems: "center", paddingHorizontal: 9, paddingVertical: 6, borderRadius: 12, backgroundColor: "#EFF6FF" },
  callLiveDot: { width: 6, height: 6, borderRadius: 3, marginRight: 5, backgroundColor: "#2563EB" },
  callLiveText: { color: "#1D4ED8", fontSize: 8, fontWeight: "800", letterSpacing: 0.8 },
  callCenter: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center" },
  orbHalo: { position: "absolute", width: 252, height: 252, borderRadius: 126, backgroundColor: "#60A5FA" },
  orbShell: { width: 210, height: 210, padding: 2, overflow: "hidden", borderRadius: 105, backgroundColor: "#DBEAFE" },
  orbGradient: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 105 },
  orbCore: { width: 114, height: 114, alignItems: "center", justifyContent: "center", borderRadius: 57, backgroundColor: "#1D4ED8", borderWidth: 1, borderColor: "#BFDBFE" },
  callGreeting: { marginTop: 38, color: "#111827", fontSize: 23, fontWeight: "700" },
  callStatus: { marginTop: 8, color: "#475569", fontSize: 13 },
  callError: { marginTop: 12, color: "#B91C1C", fontSize: 11, textAlign: "center" },
  callControlsDock: { width: 270, height: 76, flexDirection: "row", alignItems: "center", justifyContent: "space-around", borderRadius: 40, borderWidth: 1, borderColor: "#CBD5E1", backgroundColor: "#FFFFFF" },
  callSideControl: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: "#EFF6FF", borderWidth: 1, borderColor: "#BFDBFE" },
  callMutedControl: { backgroundColor: "#FEF2F2", borderColor: "#FECACA" },
  callMicControl: { backgroundColor: "#EFF6FF", borderColor: "#BFDBFE" },
  callEndButton: { width: 62, height: 62, alignItems: "center", justifyContent: "center", borderRadius: 31, backgroundColor: "#DC2626", borderWidth: 2, borderColor: "#7F1D1D" },
  callFooter: { marginTop: 13, color: "#64748B", fontSize: 9 },
};
