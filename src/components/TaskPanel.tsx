import { CheckCircle2, Pause, Play, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import type { TaskRecord } from '../../shared/types.ts';

const STATE_TEXT_COLOR: Record<TaskRecord['state'], string> = {
  IDLE: 'text-slate-400',
  UNDERSTANDING: 'text-sky-400',
  PLANNING: 'text-sky-400',
  WAITING_FOR_PERMISSION: 'text-amber-400',
  EXECUTING: 'text-sky-300',
  VERIFYING: 'text-sky-300',
  COMPLETED: 'text-emerald-400',
  FAILED: 'text-red-400',
  PAUSED: 'text-amber-300',
  CANCELLED: 'text-slate-400',
};

export function TaskPanel({
  tasks,
  onAction,
}: {
  tasks: TaskRecord[];
  onAction: (taskId: string, action: 'approve' | 'deny' | 'pause' | 'resume' | 'cancel' | 'retry') => void;
}) {
  if (tasks.length === 0) {
    return (
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 text-center">
        <p className="text-sm font-medium text-slate-200">No active tasks yet</p>
        <p className="text-xs text-slate-400 mt-1">
          Send a text or voice command to initiate the multi-agent task state machine.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {tasks.map((task) => {
        const currentStep = task.steps[task.currentStepIndex];
        const canPause =
          task.state === 'EXECUTING' || task.state === 'PLANNING' || task.state === 'WAITING_FOR_PERMISSION';
        const canResume = task.state === 'PAUSED';
        const canCancel =
          task.state !== 'COMPLETED' && task.state !== 'CANCELLED' && task.state !== 'FAILED';
        const canRetry = task.state === 'FAILED' || task.state === 'CANCELLED';

        return (
          <div
            key={task.id}
            className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-slate-100 truncate">{task.title}</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
                  <span className={STATE_TEXT_COLOR[task.state]}>{task.state}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{task.progress}%</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {task.sourceDevice} to {task.targetDevice}
                  </span>
                  {task.providerUsed && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{task.providerUsed}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {task.state === 'WAITING_FOR_PERMISSION' && (
                  <>
                    <button
                      onClick={() => onAction(task.id, 'approve')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      onClick={() => onAction(task.id, 'deny')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 transition-colors whitespace-nowrap shrink-0"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Deny
                    </button>
                  </>
                )}
                {canPause && (
                  <button
                    onClick={() => onAction(task.id, 'pause')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                )}
                {canResume && (
                  <button
                    onClick={() => onAction(task.id, 'resume')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Resume
                  </button>
                )}
                {canRetry && (
                  <button
                    onClick={() => onAction(task.id, 'retry')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry
                  </button>
                )}
                {canCancel && (
                  <button
                    onClick={() => onAction(task.id, 'cancel')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-900/60 hover:bg-red-950/50 text-red-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-all duration-300"
                style={{ width: `${task.progress}%` }}
              />
            </div>

            {task.state === 'WAITING_FOR_PERMISSION' && currentStep && (
              <div className="flex items-start gap-3 p-3 rounded-lg bg-amber-950/30 border border-amber-800/50 text-xs text-amber-200">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Confirmation Required ({currentStep.permissionType})</p>
                  <p className="text-amber-200/80 mt-0.5">{currentStep.permissionReason}</p>
                </div>
              </div>
            )}

            <div className="divide-y divide-slate-800/60 border-t border-slate-800/60 pt-2">
              {task.steps.map((step, idx) => (
                <div key={step.id} className="py-2 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono tabular-nums text-slate-500 mr-2">
                      {idx + 1}.
                    </span>
                    <span className="text-slate-200">{step.title}</span>
                    <span className="text-slate-500 ml-2">({step.agentId})</span>
                  </div>
                  <span className="font-mono text-slate-400 shrink-0">{step.status}</span>
                </div>
              ))}
            </div>

            {task.errorDetails && (
              <p className="text-xs text-red-300 bg-red-950/30 border border-red-900/50 rounded-lg p-3">
                Error: {task.errorDetails}
              </p>
            )}
            {task.finalResult && task.state === 'COMPLETED' && (
              <pre className="text-xs text-slate-200 bg-slate-950/70 border border-slate-800/80 rounded-lg p-3 whitespace-pre-wrap font-mono overflow-x-auto">
                {task.finalResult}
              </pre>
            )}
          </div>
        );
      })}
    </div>
  );
}
