import { ShieldCheck } from 'lucide-react';
import type { AgentDefinition, AuditLogEntry } from '../../shared/types.ts';

export function AgentsPanel({
  agents,
  auditLogs,
}: {
  agents: AgentDefinition[];
  auditLogs: AuditLogEntry[];
}) {
  return (
    <div className="space-y-6">
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Specialized Multi-Agent Architecture ({agents.length} Agents)
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Each agent enforces strict tool allowlists, typed schemas, and user-confirmation boundaries.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-5">
          {agents.map((agent) => (
            <div
              key={agent.id}
              className="border border-slate-800/80 bg-[#050811] rounded-xl p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">{agent.name}</h3>
                <span className="text-xs font-mono text-sky-400">{agent.id}</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{agent.responsibility}</p>
              <div className="text-xs text-slate-400 space-y-1 pt-1">
                <div>
                  <span className="text-slate-500">Tools: </span>
                  <span className="font-mono text-slate-300">{agent.allowedTools.join(' · ')}</span>
                </div>
                <div>
                  <span className="text-slate-500">Boundary: </span>
                  <span>{agent.permissionBoundary}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-100">Security & Permission Audit Log</h3>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-400">No security audit events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Actor</th>
                  <th className="py-2 pr-4 font-medium">Action</th>
                  <th className="py-2 pr-4 font-medium">Decision</th>
                  <th className="py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-900/40">
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-200">{log.actorDevice}</td>
                    <td className="py-2.5 pr-4 font-mono text-slate-300">{log.action}</td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={
                          log.decision === 'allowed'
                            ? 'text-emerald-400'
                            : log.decision === 'pending'
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }
                      >
                        {log.decision}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-300">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
