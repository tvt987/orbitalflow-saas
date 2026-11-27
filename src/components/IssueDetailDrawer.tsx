import React, { useEffect, useMemo, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import {
  type InlineToken,
  type MarkdownBlock,
  parseMarkdownBlocks,
} from '../engines/markdownParser';
import { type PolicyEvaluation, type RbacRole, canPerform } from '../engines/rbacEngine';
import {
  STATUS_ORDER,
  type CpmNode,
  type SprintTask,
  type TaskPriority,
  type TaskStatus,
} from '../engines/sprintGanttEngine';
import type { Translations } from '../i18n/translations';
import { CloseIcon, LockIcon, MessageSquareIcon } from './Icons';
import { GuardedButton } from './PermissionGuard';

export interface IssueDetailDrawerProps {
  task: SprintTask | null;
  cpmNode?: CpmNode;
  org: OrganizationProfile;
  role: RbacRole;
  t: Translations;
  onClose: () => void;
  onUpdateTask: (
    taskId: string,
    patch: {
      title: string;
      assignee: string;
      priority: TaskPriority;
      storyPoints: number;
      durationDays: number;
      description: string;
    }
  ) => void;
  onChangeStatus: (task: SprintTask, targetStatus: TaskStatus) => void;
  onAddComment: (taskId: string, body: string) => void;
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
}

const renderInlineTokens = (tokens: InlineToken[], keyPrefix: string) =>
  tokens.map((tok, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (tok.type === 'bold') {
      return (
        <strong key={key} className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
          {tok.value}
        </strong>
      );
    }
    if (tok.type === 'italic') {
      return (
        <em key={key} className="italic">
          {tok.value}
        </em>
      );
    }
    if (tok.type === 'code') {
      return (
        <code
          key={key}
          className="font-mono text-[11px] px-1.5 py-0.5 rounded"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--brand-primary)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {tok.value}
        </code>
      );
    }
    return <React.Fragment key={key}>{tok.value}</React.Fragment>;
  });

const SafeMarkdownRenderer: React.FC<{ markdown: string }> = ({ markdown }) => {
  const blocks = useMemo<MarkdownBlock[]>(() => parseMarkdownBlocks(markdown), [markdown]);

  if (blocks.length === 0) {
    return (
      <p className="text-xs italic" style={{ color: 'var(--ink-muted)' }}>
        No specification added yet. Switch to Edit Spec to author technical notes in Markdown.
      </p>
    );
  }

  return (
    <div className="space-y-2.5 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          const headingClass =
            block.level === 1
              ? 'text-sm font-bold tracking-tight'
              : block.level === 2
                ? 'text-xs font-semibold uppercase tracking-wider pt-1'
                : 'text-xs font-semibold';
          return (
            <h4
              key={idx}
              className={headingClass}
              style={{ color: 'var(--ink-primary)' }}
            >
              {renderInlineTokens(block.tokens, `h-${idx}`)}
            </h4>
          );
        }

        if (block.type === 'list') {
          return (
            <ul key={idx} className="list-disc pl-4 space-y-1">
              {block.items.map((itemTokens, itemIdx) => (
                <li key={itemIdx}>{renderInlineTokens(itemTokens, `li-${idx}-${itemIdx}`)}</li>
              ))}
            </ul>
          );
        }

        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={idx}
              className="pl-3 py-1.5 rounded-r text-xs"
              style={{
                borderLeft: '3px solid var(--brand-primary)',
                backgroundColor: 'var(--brand-tint)',
                color: 'var(--ink-primary)',
              }}
            >
              {renderInlineTokens(block.tokens, `bq-${idx}`)}
            </blockquote>
          );
        }

        if (block.type === 'code') {
          return (
            <pre
              key={idx}
              className="rounded-lg p-3 overflow-x-auto font-mono text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--ink-primary)',
              }}
            >
              <code>{block.content}</code>
            </pre>
          );
        }

        return (
          <p key={idx}>{renderInlineTokens(block.tokens, `p-${idx}`)}</p>
        );
      })}
    </div>
  );
};

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const IssueDetailDrawer: React.FC<IssueDetailDrawerProps> = ({
  task,
  cpmNode,
  org,
  role,
  t,
  onClose,
  onUpdateTask,
  onChangeStatus,
  onAddComment,
  onRbacDenied,
}) => {
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('high');
  const [storyPoints, setStoryPoints] = useState(5);
  const [durationDays, setDurationDays] = useState(3);
  const [description, setDescription] = useState('');
  const [specTab, setSpecTab] = useState<'preview' | 'edit'>('preview');
  const [commentBody, setCommentBody] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const canWrite = canPerform(role, 'issue:write');

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setAssignee(task.assignee);
    setPriority(task.priority);
    setStoryPoints(task.storyPoints);
    setDurationDays(task.durationDays);
    setDescription(task.description ?? '');
    setSavedNotice(false);
  }, [task]);

  useEffect(() => {
    if (!task) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [task, onClose]);

  if (!task) return null;

  const isDirty =
    title.trim() !== task.title ||
    assignee.trim() !== task.assignee ||
    priority !== task.priority ||
    storyPoints !== task.storyPoints ||
    durationDays !== task.durationDays ||
    description !== (task.description ?? '');

  const handleSave = () => {
    if (!title.trim()) return;
    onUpdateTask(task.id, {
      title: title.trim(),
      assignee: assignee.trim() || 'Unassigned',
      priority,
      storyPoints,
      durationDays,
      description,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handlePostComment = () => {
    const clean = commentBody.trim();
    if (!clean) return;
    onAddComment(task.id, clean);
    setCommentBody('');
  };

  const comments = task.comments ?? [];

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Issue details ${task.key}`}
      data-testid="issue-detail-drawer"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-Over Panel */}
      <aside
        className="relative z-10 w-full max-w-[560px] h-full flex flex-col shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderLeft: '1px solid var(--border-strong)',
        }}
      >
        {/* Drawer Header */}
        <div
          className="px-5 py-3.5 flex items-center justify-between gap-2 shrink-0"
          style={{ borderBottom: '1px solid var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              data-testid="drawer-issue-key"
              className="font-mono text-xs font-semibold px-2 py-0.5 rounded"
              style={{
                backgroundColor: 'var(--brand-tint)',
                color: 'var(--brand-primary)',
                border: '1px solid var(--brand-border)',
              }}
            >
              {task.key}
            </span>
            {cpmNode?.isCritical ? (
              <span
                className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  color: 'var(--danger-fg)',
                }}
              >
                {t.sprint.criticalBadge}
              </span>
            ) : (
              <span
                className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-muted)',
                }}
              >
                +{cpmNode?.totalFloat ?? 0}d {t.sprint.floatDays}
              </span>
            )}
            <span className="text-[11px] font-mono truncate" style={{ color: 'var(--ink-muted)' }}>
              {org.slug}
            </span>
          </div>

          <button
            type="button"
            data-testid="drawer-close-btn"
            onClick={onClose}
            aria-label="Close issue drawer"
            className="p-1.5 rounded-lg cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--ink-secondary)',
            }}
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!canWrite && (
            <div
              className="rounded-lg px-3 py-2 flex items-center gap-2 text-xs"
              style={{
                backgroundColor: 'var(--amber-bg)',
                color: 'var(--amber-fg)',
                border: '1px solid var(--amber-border)',
              }}
            >
              <LockIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{t.sprint.drawer.readOnlyNotice}</span>
            </div>
          )}

          {/* Editable Title */}
          <div>
            <label
              htmlFor="drawer-title-input"
              className="block text-[10.5px] font-semibold uppercase tracking-wider mb-1.5"
              style={{ color: 'var(--ink-muted)' }}
            >
              {t.sprint.issueTitleLabel}
            </label>
            <input
              id="drawer-title-input"
              data-testid="drawer-title-input"
              type="text"
              value={title}
              disabled={!canWrite}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full text-sm font-semibold rounded-lg px-3 py-2 outline-none disabled:opacity-70"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--ink-primary)',
              }}
            />
          </div>

          {/* Workflow Stage Pills */}
          <div>
            <span
              className="block text-[10.5px] font-semibold uppercase tracking-wider mb-1.5"
              style={{ color: 'var(--ink-muted)' }}
            >
              {t.sprint.drawer.stageLabel}
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {STATUS_ORDER.map((status) => {
                const active = task.status === status;
                return (
                  <GuardedButton
                    key={status}
                    role={role}
                    capability="issue:write"
                    orgId={org.id}
                    targetName={`${task.key}:stage:${status}`}
                    testId={`drawer-stage-${status}`}
                    onAllowed={() => {
                      if (!active) onChangeStatus(task, status);
                    }}
                    onDenied={onRbacDenied}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium justify-center"
                    style={{
                      backgroundColor: active ? 'var(--brand-primary)' : 'var(--bg-subtle)',
                      color: active ? '#FFFFFF' : 'var(--ink-secondary)',
                      border: `1px solid ${active ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
                    }}
                  >
                    {t.sprint.columns[status]}
                  </GuardedButton>
                );
              })}
            </div>
          </div>

          {/* Metadata Grid */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label
                htmlFor="drawer-priority"
                className="block text-[10.5px] font-semibold uppercase tracking-wider mb-1"
                style={{ color: 'var(--ink-muted)' }}
              >
                {t.sprint.priorityLabel}
              </label>
              <select
                id="drawer-priority"
                data-testid="drawer-priority-select"
                value={priority}
                disabled={!canWrite}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full rounded-lg px-2.5 py-2 outline-none disabled:opacity-70"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-primary)',
                }}
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="drawer-assignee"
                className="block text-[10.5px] font-semibold uppercase tracking-wider mb-1"
                style={{ color: 'var(--ink-muted)' }}
              >
                {t.sprint.assigneeLabel}
              </label>
              <input
                id="drawer-assignee"
                data-testid="drawer-assignee-input"
                type="text"
                value={assignee}
                disabled={!canWrite}
                onChange={(e) => setAssignee(e.target.value)}
                className="w-full rounded-lg px-2.5 py-2 outline-none disabled:opacity-70"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-primary)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="drawer-points"
                className="block text-[10.5px] font-semibold uppercase tracking-wider mb-1"
                style={{ color: 'var(--ink-muted)' }}
              >
                {t.sprint.pointsLabel}
              </label>
              <input
                id="drawer-points"
                data-testid="drawer-points-input"
                type="number"
                min={1}
                max={21}
                value={storyPoints}
                disabled={!canWrite}
                onChange={(e) => setStoryPoints(Math.max(1, Math.min(21, Number(e.target.value))))}
                className="w-full rounded-lg px-2.5 py-2 font-mono tabular-nums outline-none disabled:opacity-70"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-primary)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="drawer-duration"
                className="block text-[10.5px] font-semibold uppercase tracking-wider mb-1"
                style={{ color: 'var(--ink-muted)' }}
              >
                {t.sprint.durationLabel}
              </label>
              <input
                id="drawer-duration"
                data-testid="drawer-duration-input"
                type="number"
                min={1}
                max={20}
                value={durationDays}
                disabled={!canWrite}
                onChange={(e) => setDurationDays(Math.max(1, Math.min(20, Number(e.target.value))))}
                className="w-full rounded-lg px-2.5 py-2 font-mono tabular-nums outline-none disabled:opacity-70"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-primary)',
                }}
              />
            </div>
          </div>

          {/* Markdown Spec Editor & Safe React Preview */}
          <div
            className="rounded-xl overflow-hidden"
            style={{ border: '1px solid var(--border-hairline)' }}
          >
            <div
              className="px-3.5 py-2 flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border-hairline)',
              }}
            >
              <span className="text-[11px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
                {t.sprint.drawer.specHeading}
              </span>
              <div className="inline-flex rounded-md p-0.5 gap-0.5" style={{ backgroundColor: 'var(--bg-surface)' }}>
                <button
                  type="button"
                  data-testid="drawer-spec-preview-tab"
                  onClick={() => setSpecTab('preview')}
                  className="px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: specTab === 'preview' ? 'var(--brand-tint)' : 'transparent',
                    color: specTab === 'preview' ? 'var(--brand-primary)' : 'var(--ink-muted)',
                  }}
                >
                  {t.sprint.drawer.previewTab}
                </button>
                <button
                  type="button"
                  data-testid="drawer-spec-edit-tab"
                  onClick={() => setSpecTab('edit')}
                  className="px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: specTab === 'edit' ? 'var(--brand-tint)' : 'transparent',
                    color: specTab === 'edit' ? 'var(--brand-primary)' : 'var(--ink-muted)',
                  }}
                >
                  {t.sprint.drawer.editTab}
                </button>
              </div>
            </div>

            <div className="p-3.5" data-testid="drawer-spec-content">
              {specTab === 'preview' ? (
                <SafeMarkdownRenderer markdown={description} />
              ) : (
                <textarea
                  data-testid="drawer-spec-textarea"
                  rows={7}
                  value={description}
                  disabled={!canWrite}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="## Spec&#10;- Write acceptance criteria using **bold**, `inline code`, or ```fenced blocks```"
                  className="w-full rounded-lg p-2.5 font-mono text-[11.5px] leading-relaxed outline-none resize-y disabled:opacity-70"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                />
              )}
            </div>
          </div>

          {/* Save Action Bar */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium" style={{ color: 'var(--emerald-fg)' }}>
              {savedNotice ? t.sprint.drawer.savedToast : ''}
            </span>
            <GuardedButton
              role={role}
              capability="issue:write"
              orgId={org.id}
              targetName={`${task.key}:update`}
              testId="drawer-save-btn"
              onAllowed={handleSave}
              onDenied={onRbacDenied}
              disabled={canWrite && !isDirty}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-45"
            >
              {t.sprint.drawer.saveChanges}
            </GuardedButton>
          </div>

          {/* Threaded Team Comments */}
          <div
            className="pt-4 space-y-3"
            style={{ borderTop: '1px solid var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <MessageSquareIcon className="w-3.5 h-3.5 text-[#4F46E5]" />
                <h3 className="text-xs font-semibold">
                  {t.sprint.drawer.commentsHeading} ({comments.length})
                </h3>
              </div>
              <span className="text-[10.5px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                BroadcastChannel Synced
              </span>
            </div>

            {comments.length === 0 ? (
              <p
                className="text-xs rounded-lg px-3 py-2.5"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-muted)',
                }}
              >
                {t.sprint.drawer.noComments}
              </p>
            ) : (
              <div className="space-y-2.5" data-testid="drawer-comments-list">
                {comments.map((cmt) => (
                  <div
                    key={cmt.id}
                    className="rounded-lg p-3 space-y-1.5"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-5 h-5 rounded-full text-[9.5px] font-mono font-bold flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: 'var(--brand-tint)',
                            color: 'var(--brand-primary)',
                            border: '1px solid var(--brand-border)',
                          }}
                        >
                          {initialsFor(cmt.author)}
                        </span>
                        <span className="font-semibold truncate">{cmt.author}</span>
                        <span
                          className="text-[9.5px] font-mono px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--ink-muted)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          {cmt.role}
                        </span>
                      </div>
                      <span
                        className="text-[10px] font-mono shrink-0"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {cmt.createdAtIso.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <p
                      className="text-xs leading-relaxed whitespace-pre-wrap"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      {cmt.body}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Comment Composer */}
            <div className="space-y-2">
              <textarea
                data-testid="drawer-comment-input"
                rows={2}
                value={commentBody}
                disabled={!canWrite}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder={t.sprint.drawer.commentPlaceholder}
                className="w-full rounded-lg px-3 py-2 text-xs outline-none resize-none disabled:opacity-65"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-primary)',
                }}
              />
              <div className="flex justify-end">
                <GuardedButton
                  role={role}
                  capability="issue:write"
                  orgId={org.id}
                  targetName={`${task.key}:comment`}
                  testId="drawer-comment-submit"
                  onAllowed={handlePostComment}
                  onDenied={onRbacDenied}
                  disabled={canWrite && !commentBody.trim()}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-45"
                >
                  {t.sprint.drawer.postComment}
                </GuardedButton>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};

export default IssueDetailDrawer;
