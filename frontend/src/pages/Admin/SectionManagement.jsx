import React, { useMemo, useState } from 'react';
import { Check, Layers, Plus, Trash2 } from 'lucide-react';
import { useMasterData } from '../../components/common/masterData';
import { useModuleState } from '../../components/common/moduleState';

const SECTIONS_NAMESPACE = 'admin-class-sections';
const STREAMS_NAMESPACE = 'admin-class-streams';

const normalizeSectionConfig = (value) => ({
  sections: Array.isArray(value?.sections)
    ? value.sections.filter((section) =>
      section && typeof section.id === 'string' && typeof section.name === 'string'
    )
    : [],
  assignmentMode: value?.assignmentMode === 'byClass' ? 'byClass' : 'all',
  classAssignments:
    value?.classAssignments && typeof value.classAssignments === 'object'
      ? Object.fromEntries(
        Object.entries(value.classAssignments).map(([className, ids]) => [
          className,
          Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [],
        ])
      )
      : {},
});

const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const SectionManagement = () => {
  const [storedConfig, setStoredConfig, configMeta] = useModuleState(SECTIONS_NAMESPACE, {
    sections: [],
    assignmentMode: 'all',
    classAssignments: {},
  });
  const [, setStreams, streamsMeta] = useModuleState(STREAMS_NAMESPACE, []);
  const { classNames, isLoading: masterDataLoading } = useMasterData();
  const [newSectionName, setNewSectionName] = useState('');
  const [error, setError] = useState('');
  const config = useMemo(() => normalizeSectionConfig(storedConfig), [storedConfig]);
  const isLoading = configMeta.isLoading || streamsMeta.isLoading || masterDataLoading;
  const storageError = configMeta.error || streamsMeta.error;

  const addSection = (event) => {
    event.preventDefault();
    const name = newSectionName.trim();
    if (!name) return;
    if (config.sections.some((section) => section.name.toLowerCase() === name.toLowerCase())) {
      setError('A section with this name already exists.');
      return;
    }

    setError('');
    setStoredConfig((current) => {
      const normalized = normalizeSectionConfig(current);
      return {
        ...normalized,
        sections: [...normalized.sections, { id: createId(), name }],
      };
    });
    setNewSectionName('');
  };

  const setAssignmentMode = (assignmentMode) => {
    setStoredConfig((current) => {
      const normalized = normalizeSectionConfig(current);
      const classAssignments = { ...normalized.classAssignments };
      if (assignmentMode === 'byClass' && normalized.assignmentMode === 'all') {
        classNames.forEach((className) => {
          if (!Object.hasOwn(classAssignments, className)) {
            classAssignments[className] = normalized.sections.map((section) => section.id);
          }
        });
      }
      return { ...normalized, assignmentMode, classAssignments };
    });
  };

  const toggleClassSection = (className, sectionId) => {
    setStoredConfig((current) => {
      const normalized = normalizeSectionConfig(current);
      const currentSections = normalized.classAssignments[className] ||
        (normalized.assignmentMode === 'all'
          ? normalized.sections.map((section) => section.id)
          : []);
      const nextSections = currentSections.includes(sectionId)
        ? currentSections.filter((id) => id !== sectionId)
        : [...currentSections, sectionId];
      return {
        ...normalized,
        assignmentMode: 'byClass',
        classAssignments: {
          ...normalized.classAssignments,
          [className]: nextSections,
        },
      };
    });
  };

  const removeSection = (section) => {
    if (!window.confirm(
      `Remove section "${section.name}"? It will also be removed from any streams that include it.`
    )) return;

    setStoredConfig((current) => {
      const normalized = normalizeSectionConfig(current);
      return {
        ...normalized,
        sections: normalized.sections.filter((item) => item.id !== section.id),
        classAssignments: Object.fromEntries(
          Object.entries(normalized.classAssignments).map(([className, ids]) => [
            className,
            ids.filter((id) => id !== section.id),
          ])
        ),
      };
    });
    setStreams((current) =>
      (Array.isArray(current) ? current : []).map((stream) => ({
        ...stream,
        sectionIds: (Array.isArray(stream.sectionIds) ? stream.sectionIds : [])
          .filter((id) => id !== section.id),
      }))
    );
  };

  return (
    <div className="flex-1 min-h-screen p-6 font-sans text-slate-900">
      <header className="glass-card mb-6 flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <Layers className="h-5 w-5" /> Section Management
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Define sections once, then apply the same sections to every class or choose sections class by class.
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
          <h2 className="mb-4 text-sm font-bold">Add a section</h2>
          <form onSubmit={addSection} className="space-y-3">
            <label className="block text-xs font-semibold text-slate-600" htmlFor="new-section-name">
              Section name
            </label>
            <input
              id="new-section-name"
              disabled={isLoading}
              value={newSectionName}
              onChange={(event) => {
                setNewSectionName(event.target.value);
                setError('');
              }}
              placeholder="e.g. A, B, C"
              className="w-full rounded-xl border border-slate-200 bg-white/70 p-3 text-sm outline-none focus:border-indigo-400"
            />
            {error && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}
            <button type="submit" disabled={isLoading} className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50">
              <Plus className="h-4 w-4" /> Add section
            </button>
          </form>
          <p className="mt-4 text-xs text-slate-500">
            Sections are standalone. Streams are managed separately and can contain these sections.
          </p>
        </section>

        <section className="glass-card rounded-3xl p-6 xl:col-span-2">
          <h2 className="text-sm font-bold">Where should sections apply?</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {[
              {
                value: 'all',
                title: 'Same sections for all classes',
                description: 'Every section in this list applies to every class, including classes added later.',
              },
              {
                value: 'byClass',
                title: 'Choose sections per class',
                description: 'Keep one section catalog, then select which sections each class uses.',
              },
            ].map((option) => (
              <label key={option.value} className={`cursor-pointer rounded-2xl border p-4 ${config.assignmentMode === option.value ? 'border-indigo-400 bg-indigo-50/70' : 'border-slate-200 bg-white/40'}`}>
                <span className="flex items-center gap-2 text-sm font-bold">
                  <input
                    type="radio"
                    name="section-assignment-mode"
                    value={option.value}
                    checked={config.assignmentMode === option.value}
                    disabled={isLoading}
                    onChange={() => setAssignmentMode(option.value)}
                    className="accent-indigo-600"
                  />
                  {option.title}
                </span>
                <span className="mt-2 block pl-6 text-xs text-slate-500">{option.description}</span>
              </label>
            ))}
          </div>

          <div className="mt-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Defined sections ({config.sections.length})
            </h3>
            {config.sections.length === 0 ? (
              <p className="rounded-xl bg-white/50 p-4 text-sm text-slate-500">No sections defined yet.</p>
            ) : (
              <div className="space-y-2">
                {config.sections.map((section) => (
                  <div key={section.id} className="flex items-center justify-between rounded-xl border border-slate-200/70 bg-white/50 p-3">
                    <span className="font-semibold">{section.name}</span>
                    <button
                      type="button"
                      onClick={() => removeSection(section)}
                      disabled={isLoading}
                      aria-label={`Remove section ${section.name}`}
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {config.assignmentMode === 'byClass' && (
            <div className="mt-6 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Section assignment by class</h3>
              {classNames.length === 0 ? (
                <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">Create classes in Class Preferences first.</p>
              ) : config.sections.length === 0 ? (
                <p className="rounded-xl bg-white/50 p-4 text-sm text-slate-500">Add sections above before assigning them to classes.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {classNames.map((className) => {
                    const assignedIds = config.classAssignments[className] || [];
                    return (
                      <div key={className} className="rounded-2xl border border-slate-200/70 bg-white/40 p-4">
                        <h4 className="mb-3 text-sm font-bold">{className}</h4>
                        <div className="flex flex-wrap gap-2">
                          {config.sections.map((section) => {
                            const selected = assignedIds.includes(section.id);
                            return (
                              <button
                                key={section.id}
                                type="button"
                                aria-pressed={selected}
                                disabled={configMeta.isLoading}
                                onClick={() => toggleClassSection(className, section.id)}
                                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold ${selected ? 'border-indigo-300 bg-indigo-100 text-indigo-800' : 'border-slate-200 bg-white text-slate-600'}`}
                              >
                                {selected && <Check className="h-3 w-3" />}
                                {section.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default SectionManagement;
