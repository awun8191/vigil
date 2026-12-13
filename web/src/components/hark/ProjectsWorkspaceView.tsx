import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, FolderKanban, Plus, Trash2, X } from 'lucide-react';
import { DocumentModal } from '@/components/ui/DocumentModal';
import { FormField } from '@/components/ui/FormField';
import {
  useCreateProject,
  useDeleteProject,
  useProjectDetail,
  useProjects,
  useUpdateProject,
  useUploadProjectFiles,
} from '@/queries/projects';
import { MessageStream } from '@/components/chat/MessageStream';
import type { StreamMessage } from '@/types';

interface Props {
  activeProjectId: string | null;
  onActiveProjectChange: (projectId: string | null) => void;
  messages: StreamMessage[];
  streamedText: string;
  streaming: boolean;
  activeRunId?: string | null;
  trailing?: ReactNode;
  onPromptSelect: (prompt: string) => void;
}

export function ProjectsWorkspaceView({
  activeProjectId,
  onActiveProjectChange,
  messages,
  streamedText,
  streaming,
  activeRunId = null,
  trailing,
  onPromptSelect,
}: Props) {
  const projectsQuery = useProjects();
  const projects = projectsQuery.data ?? [];

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => activeProjectId ?? null,
  );
  const [creatingProject, setCreatingProject] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDescription, setNewProjectDescription] = useState('');
  const [newProjectInstructions, setNewProjectInstructions] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editInstructions, setEditInstructions] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-select first workspace when list loads and none is selected yet
  useEffect(() => {
    if (selectedProjectId && projects.some((p) => p.id === selectedProjectId)) return;
    if (activeProjectId && projects.some((p) => p.id === activeProjectId)) {
      setSelectedProjectId(activeProjectId);
      return;
    }
    if (projects.length > 0 && !creatingProject) {
      setSelectedProjectId(projects[0]!.id);
    }
  }, [projects, selectedProjectId, activeProjectId, creatingProject]);

  const effectiveProject =
    projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null;
  const projectDetailQuery = useProjectDetail(effectiveProject?.id ?? null);

  const createProjectMutation = useCreateProject();
  const updateProjectMutation = useUpdateProject();
  const deleteProjectMutation = useDeleteProject();
  const uploadProjectFilesMutation = useUploadProjectFiles();

  useEffect(() => {
    if (!effectiveProject) return;
    setEditDescription(projectDetailQuery.data?.description ?? effectiveProject.description ?? '');
    setEditInstructions(projectDetailQuery.data?.instructions ?? effectiveProject.instructions ?? '');
    setEditingMeta(false);
  }, [effectiveProject?.id, projectDetailQuery.data?.description, projectDetailQuery.data?.instructions]);

  const handleSelectWorkspace = (projectId: string) => {
    setCreatingProject(false);
    setSelectedProjectId(projectId);
    onActiveProjectChange(projectId);
  };

  const workspaceListBody = (
    <div className="flex flex-1 flex-col justify-between">
      <div>
        <div className="flex items-center justify-between px-1.5 pb-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]">
            Workspaces
          </span>
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--text)]" />
        </div>

        {projectsQuery.isLoading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-11 animate-pulse rounded-[14px] bg-[var(--panel-inset-strong)] motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <p className="rounded-[14px] bg-[var(--panel-inset-strong)] px-3.5 py-3 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            No workspaces yet. Create one to isolate files and instructions.
          </p>
        ) : (
          <ul className="space-y-2">
            {projects.map((project) => {
              const isSelected = project.id === effectiveProject?.id && !creatingProject;
              const isActiveScope = project.id === activeProjectId;
              return (
                <li key={project.id}>
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectWorkspace(project.id);
                      setMobileSheetOpen(false);
                    }}
                    className={`flex h-11 w-full items-center justify-between gap-2 rounded-[14px] px-3.5 text-left text-[13px] font-medium transition-all ${
                      isSelected
                        ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                        : 'bg-[var(--panel-inset-strong)] text-[var(--text)] hover:bg-[var(--card-hover)]'
                    }`}
                  >
                    <span className="truncate">{project.name}</span>
                    {(isSelected || isActiveScope) ? (
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          isSelected ? 'bg-current' : 'bg-[var(--text-muted)]'
                        }`}
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          setCreatingProject((prev) => !prev);
          setMobileSheetOpen(false);
        }}
        className="mt-4 flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-[13px] font-medium text-[var(--text)] transition-transform hover:scale-[1.01] active:scale-[0.99]"
      >
        <Plus size={14} strokeWidth={1.75} />
        New workspace
      </button>
    </div>
  );

  const contextCards = effectiveProject ? (
    <>
      <div className="hark-card rounded-[26px] p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]">
            Standing Instructions
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setEditingMeta((v) => !v)}
              className="text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
            >
              {editingMeta ? 'Cancel' : 'Edit'}
            </button>
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--text)]" />
          </div>
        </div>

        {editingMeta ? (
          <div className="mt-3 space-y-2.5">
            <FormField label="Short description">
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="text"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="Short description"
                  className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-2 text-[12.5px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              )}
            </FormField>
            <FormField label="Standing instructions">
              {(fieldProps) => (
                <textarea
                  {...fieldProps}
                  value={editInstructions}
                  onChange={(e) => setEditInstructions(e.target.value)}
                  placeholder="Standing project instructions..."
                  rows={4}
                  className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              )}
            </FormField>
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  deleteProjectMutation.mutate(
                    {
                      projectId: effectiveProject.id,
                      scope: `projects:delete:${effectiveProject.id}`,
                    },
                    {
                      onSuccess: () => {
                        if (activeProjectId === effectiveProject.id) {
                          onActiveProjectChange(null);
                        }
                        setSelectedProjectId(null);
                      },
                    },
                  );
                }}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[var(--signal-vermilion)] hover:bg-[var(--tag-urgent-bg)]"
              >
                <Trash2 size={12} />
                Delete
              </button>
              <button
                type="button"
                disabled={updateProjectMutation.isPending}
                onClick={() =>
                  updateProjectMutation.mutate(
                    {
                      projectId: effectiveProject.id,
                      body: {
                        description: editDescription.trim() || null,
                        instructions: editInstructions.trim() || null,
                      },
                      scope: `projects:update:${effectiveProject.id}:${Date.now()}`,
                    },
                    {
                      onSuccess: () => setEditingMeta(false),
                    },
                  )
                }
                className="h-8 rounded-full bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-50"
              >
                {updateProjectMutation.isPending ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-3 whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {projectDetailQuery.data?.instructions ||
              effectiveProject.instructions ||
              effectiveProject.description ||
              'No standing instructions set for this workspace.'}
          </p>
        )}
      </div>

      <div className="hark-card rounded-[26px] p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]">
            /WORKSPACE
          </span>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const selected = Array.from(e.target.files ?? []);
                if (selected.length > 0) {
                  uploadProjectFilesMutation.mutate({
                    projectId: effectiveProject.id,
                    files: selected,
                  });
                }
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={uploadProjectFilesMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="text-[12px] font-medium text-[var(--text)] transition-opacity hover:opacity-70 disabled:opacity-50"
            >
              {uploadProjectFilesMutation.isPending ? 'Uploading...' : '+ Upload'}
            </button>
          </div>
        </div>

        <div className="mt-3.5">
          {projectDetailQuery.isLoading ? (
            <div className="rounded-[14px] bg-[var(--panel-inset-strong)] px-3.5 py-3 text-[12.5px] text-[var(--text-muted)]">
              Scanning workspace...
            </div>
          ) : (projectDetailQuery.data?.files ?? []).length === 0 ? (
            <div className="rounded-[14px] bg-[var(--panel-inset-strong)] px-3.5 py-3 text-[12.5px] text-[var(--text-muted)]">
              No files in /workspace yet.
            </div>
          ) : (
            <ul className="space-y-2">
              {(projectDetailQuery.data?.files ?? []).map((file) => (
                <li
                  key={file.path}
                  className="flex items-center justify-between gap-2.5 rounded-[14px] bg-[var(--panel-inset-strong)] px-3.5 py-2.5 text-[12.5px]"
                >
                  <span className="truncate font-medium text-[var(--text)]" title={file.path}>
                    {file.path}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text)]"
                    title={`${file.size_bytes} B`}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  ) : null;

  return (
    <div className="mx-auto grid w-full max-w-[1380px] gap-6 px-4 pb-36 pt-20 sm:px-6 sm:pt-28 lg:grid-cols-[260px_minmax(0,1fr)_340px] lg:items-start">
      {/* Left Rail: WORKSPACES (desktop rail; mobile uses top workspace sheet) */}
      <aside
        aria-label="Workspaces"
        className="hark-card hidden flex-col justify-between rounded-[26px] p-4 lg:flex lg:min-h-[min(640px,calc(100dvh-11rem))]"
      >
        {workspaceListBody}
      </aside>

      {/* Center Zone: Scoped Project Stream */}
      <section aria-label="Scoped project stream" className="min-w-0">
        {creatingProject ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = newProjectName.trim();
              if (!trimmed || createProjectMutation.isPending) return;
              createProjectMutation.mutate(
                {
                  body: {
                    name: trimmed,
                    description: newProjectDescription.trim() || null,
                    instructions: newProjectInstructions.trim() || null,
                  },
                  scope: `projects:create:${Date.now()}`,
                },
                {
                  onSuccess: (created) => {
                    setCreatingProject(false);
                    setNewProjectName('');
                    setNewProjectDescription('');
                    setNewProjectInstructions('');
                    setSelectedProjectId(created.id);
                    onActiveProjectChange(created.id);
                  },
                },
              );
            }}
            className="hark-card mx-auto max-w-[660px] space-y-3.5 rounded-[26px] p-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                New Workspace
              </h2>
              <button
                type="button"
                onClick={() => setCreatingProject(false)}
                aria-label="Cancel workspace creation"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--panel-inset-strong)] text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X size={14} />
              </button>
            </div>
            <FormField label="Workspace name" required>
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="Workspace name (e.g. Vigil Core, Q4 Launch)"
                  required
                  className="w-full rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3.5 py-2.5 text-[13.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              )}
            </FormField>
            <FormField label="Short description">
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="text"
                  value={newProjectDescription}
                  onChange={(e) => setNewProjectDescription(e.target.value)}
                  placeholder="Short description (optional)"
                  className="w-full rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3.5 py-2.5 text-[13.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              )}
            </FormField>
            <FormField label="Standing instructions">
              {(fieldProps) => (
                <textarea
                  {...fieldProps}
                  value={newProjectInstructions}
                  onChange={(e) => setNewProjectInstructions(e.target.value)}
                  placeholder="Standing instructions injected into runs (optional)"
                  rows={3}
                  className="w-full rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3.5 py-2.5 text-[13.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              )}
            </FormField>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreatingProject(false)}
                className="h-9 rounded-full bg-[var(--verb-pill-secondary-bg)] px-4 text-[12.5px] font-medium text-[var(--verb-pill-secondary-text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newProjectName.trim() || createProjectMutation.isPending}
                className="h-9 rounded-full bg-[var(--btn-primary-bg)] px-5 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-50"
              >
                {createProjectMutation.isPending ? 'Creating...' : 'Create workspace'}
              </button>
            </div>
          </form>
        ) : (
          <div className="mx-auto max-w-[740px] space-y-5">
            {/* Mobile workspace switcher pill opening drawer */}
            <div className="flex items-center justify-center gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileSheetOpen(true)}
                className="chrome-pill inline-flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-medium text-[var(--text)] active:scale-95"
              >
                <FolderKanban size={14} strokeWidth={1.7} className="text-[var(--text-muted)]" />
                <span className="max-w-[180px] truncate">
                  {effectiveProject ? effectiveProject.name : 'Workspaces'}
                </span>
                <ChevronDown size={14} strokeWidth={1.75} className="text-[var(--text-muted)]" />
              </button>
            </div>

            {effectiveProject ? (
              <div className="hidden justify-center lg:flex">
                <button
                  type="button"
                  onClick={() =>
                    onActiveProjectChange(
                      activeProjectId === effectiveProject.id ? null : effectiveProject.id,
                    )
                  }
                  className="chrome-pill inline-flex h-[34px] items-center gap-2 rounded-full px-4 text-[12.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)]"
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      activeProjectId === effectiveProject.id
                        ? 'bg-[var(--text)]'
                        : 'bg-[var(--text-muted)]'
                    }`}
                  />
                  <span>{effectiveProject.name}</span>
                </button>
              </div>
            ) : null}

            <MessageStream
              messages={messages}
              streamedText={streamedText}
              streaming={streaming}
              activeRunId={activeRunId}
              trailing={trailing}
              emptyHint={
                <div className="hark-card rounded-[26px] p-6 text-center">
                  <p className="text-[14.5px] font-semibold text-[var(--text)]">
                    {effectiveProject
                      ? `Ready in ${effectiveProject.name}`
                      : 'Create a workspace to begin'}
                  </p>
                  <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
                    {effectiveProject
                      ? effectiveProject.description ||
                        'Ask below to run tasks with this workspace directory and standing instructions.'
                      : 'Workspaces give your primary stream isolated files and standing context.'}
                  </p>
                  {effectiveProject ? (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {['List workspace files', 'Summarise open work'].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => onPromptSelect(prompt)}
                          className="rounded-full bg-[var(--panel-inset-strong)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--card-hover)]"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              }
            />
          </div>
        )}
      </section>

      {/* Right Rail: Workspace Context Inspector (desktop rail; mobile uses workspace sheet) */}
      <aside aria-label="Workspace context inspector" className="hidden space-y-4 lg:block">
        {contextCards}
      </aside>

      {/* Workspaces & Context Sheet via shared DocumentModal */}
      <DocumentModal
        open={mobileSheetOpen}
        onClose={() => setMobileSheetOpen(false)}
        ariaLabel="Workspaces and context"
        title="Workspaces"
        maxWidthClass="max-w-lg"
      >
        <div className="scroll-soft flex-1 space-y-4 overflow-y-auto pb-4">
          <div className="hark-card rounded-[26px] p-4">{workspaceListBody}</div>
          {contextCards}
        </div>
      </DocumentModal>
    </div>
  );
}

export default ProjectsWorkspaceView;
