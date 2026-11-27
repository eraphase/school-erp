import React, { useMemo, useState } from 'react';
import { BookOpen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useModuleState } from '../../components/common/moduleState';

const SECTIONS_NAMESPACE = 'admin-class-sections';
const STREAMS_NAMESPACE = 'admin-class-streams';

const getSections = (value) => Array.isArray(value?.sections)
  ? value.sections.filter((section) =>
    section && typeof section.id === 'string' && typeof section.name === 'string'
  )
  : [];
const getStreams = (value) => Array.isArray(value)
  ? value.filter((stream) =>
    stream && typeof stream.id === 'string' && typeof stream.name === 'string'
  )
  : [];
const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const StreamManagement = () => {
  const [sectionConfig, , sectionMeta] = useModuleState(SECTIONS_NAMESPACE, { sections: [] });
  const [storedStreams, setStoredStreams, streamsMeta] = useModuleState(STREAMS_NAMESPACE, []);
  const [streamName, setStreamName] = useState('');
  const [selectedSectionIds, setSelectedSectionIds] = useState([]);
  const [editingStreamId, setEditingStreamId] = useState('');
  const [error, setError] = useState('');
  const sections = useMemo(() => getSections(sectionConfig), [sectionConfig]);
  const streams = useMemo(() => getStreams(storedStreams), [storedStreams]);
  const isLoading = sectionMeta.isLoading || streamsMeta.isLoading;
  const storageError = sectionMeta.error || streamsMeta.error;

  const resetForm = () => {
    setStreamName('');
    setSelectedSectionIds([]);
    setEditingStreamId('');
    setError('');
  };

  const toggleSection = (sectionId) => {
    setSelectedSectionIds((current) =>
      current.includes(sectionId)
        ? current.filter((id) => id !== sectionId)
        : [...current, sectionId]
    );
  };

  const saveStream = (event) => {
    event.preventDefault();
    const name = streamName.trim();
    if (!name) return;
    if (!selectedSectionIds.length) {
      setError('Select at least one section for this stream.');
      return;
    }
    if (streams.some((stream) =>
      stream.id !== editingStreamId && stream.name.toLowerCase() === name.toLowerCase()
    )) {
      setError('A stream with this name already exists.');
      return;
    }

    setStoredStreams((current) => {
      const currentStreams = getStreams(current);
      const savedStream = {
        id: editingStreamId || createId(),
        name,
        sectionIds: selectedSectionIds,
      };
      return editingStreamId
        ? currentStreams.map((stream) => stream.id === editingStreamId ? savedStream : stream)
        : [...currentStreams, savedStream];
    });
    resetForm();
  };

  const editStream = (stream) => {
    setStreamName(stream.name);
    setSelectedSectionIds(
      (Array.isArray(stream.sectionIds) ? stream.sectionIds : [])
        .filter((sectionId) => sections.some((section) => section.id === sectionId))
    );
    setEditingStreamId(stream.id);
    setError('');
  };

  const removeStream = (stream) => {
    if (!window.confirm(`Remove stream "${stream.name}"?`)) return;
    setStoredStreams((current) => getStreams(current).filter((item) => item.id !== stream.id));
    if (editingStreamId === stream.id) resetForm();
  };

  return (
    <div className="flex-1 min-h-screen p-6 font-sans text-slate-900">
      <header className="glass-card mb-6 flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <BookOpen className="h-5 w-5" /> Stream Management
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Create streams and place existing sections inside them. Sections are maintained separately.
          </p>
        </div>
      </header>

      {storageError && (
        <p role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          Could not load or save class structure: {storageError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="glass-card h-fit rounded-3xl p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold">{editingStreamId ? 'Edit stream' : 'Add a stream'}</h2>
            {editingStreamId && (
              <button type="button" onClick={resetForm} aria-label="Cancel editing" className="rounded-lg p-2 text-slate-500 hover:bg-white">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <form onSubmit={saveStream} className="space-y-4">
            <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
              <span>Stream name</span>
              <input
                disabled={isLoading}
                value={streamName}
                onChange={(event) => {
                  setStreamName(event.target.value);
                  setError('');
                }}
                placeholder="e.g. Science, Commerce, Humanities"
                className="w-full rounded-xl border border-slate-200 bg-white/70 p-3 text-sm outline-none focus:border-indigo-400"
              />
            </label>

            <fieldset className="space-y-2">
              <legend className="mb-2 text-xs font-semibold text-slate-600">Sections in this stream</legend>
              {sections.length === 0 ? (
                <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                  Define sections in Section Management before creating a stream.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {sections.map((section) => (
                    <label
                      key={section.id}
                      className={`cursor-pointer rounded-full border px-3 py-2 text-xs font-semibold ${selectedSectionIds.includes(section.id) ? 'border-indigo-300 bg-indigo-100 text-indigo-800' : 'border-slate-200 bg-white/70 text-slate-600'}`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedSectionIds.includes(section.id)}
                        onChange={() => toggleSection(section.id)}
                        className="sr-only"
                      />
                      {section.name}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>

            {error && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={!sections.length || isLoading}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {editingStreamId ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {editingStreamId ? 'Save stream' : 'Add stream'}
            </button>
          </form>
        </section>

        <section className="glass-card rounded-3xl p-6 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold">Streams</h2>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">{streams.length}</span>
          </div>
          {streams.length === 0 ? (
            <p className="rounded-xl bg-white/50 p-4 text-sm text-slate-500">No streams created yet.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {streams.map((stream) => {
                const streamSections = (Array.isArray(stream.sectionIds) ? stream.sectionIds : [])
                  .map((id) => sections.find((section) => section.id === id))
                  .filter(Boolean);
                return (
                  <article key={stream.id} className="rounded-2xl border border-slate-200/70 bg-white/50 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-bold">{stream.name}</h3>
                        <p className="mt-1 text-xs text-slate-500">
                          {streamSections.length
                            ? `${streamSections.length} section${streamSections.length === 1 ? '' : 's'}`
                            : 'No sections assigned'}
                        </p>
                      </div>
                      <div className="flex gap-1">
                        <button type="button" disabled={isLoading} onClick={() => editStream(stream)} aria-label={`Edit ${stream.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button type="button" disabled={isLoading} onClick={() => removeStream(stream)} aria-label={`Remove ${stream.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    {streamSections.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {streamSections.map((section) => (
                          <span key={section.id} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                            {section.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default StreamManagement;
