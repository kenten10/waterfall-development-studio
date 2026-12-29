import { phaseFlow, type Project } from './core.mjs';
const labels: Record<string, string> = {
  done: '完了',
  current: '現在の工程',
  ready: '着手可能',
  next: '次の工程',
  waiting: '待機中',
};
export function Roadmap({
  project,
  loadError,
  onAction,
}: {
  project: Project;
  loadError: string;
  onAction: (action: string, id: string) => void;
}) {
  const { rows, current } = phaseFlow(project);
  const names = new Map(project.phases.map((phase) => [phase.id, phase.name]));
  return (
    <section className="card roadmap" aria-labelledby="roadmap-title">
      <h1 id="roadmap-title">開発ロードマップ</h1>
      {loadError && (
        <p className="notice" role="alert">
          {loadError}
        </p>
      )}
      {rows.length ? (
        <>
          <p className="muted">工程を選択すると、目的・手順・成果物・完了条件を確認できます。</p>
          <ol className="road-grid" role="list">
            {rows.map(({ id, index, role, unmet }) => (
              <li key={id}>
                <button
                  className={'road-step ' + role}
                  onClick={() => onAction('phase', id)}
                  data-action="phase"
                  data-id={id}
                >
                  <span className="step-top">
                    <span className="step-number" aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="step-state">
                      {role === 'ready' && current.length ? '並行着手可能' : labels[role]}
                    </span>
                  </span>
                  <strong>{names.get(id)}</strong>
                  {role === 'next' && (
                    <span className="step-dependency">
                      {unmet.map((key) => names.get(key)).join('、')}の完了後
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <div className="empty">
          工程がありません。開発プロセスから工程を追加できます。
          <button
            className="btn"
            onClick={() => onAction('nav', 'process')}
            data-action="nav"
            data-id="process"
          >
            開発プロセスを開く
          </button>
        </div>
      )}
    </section>
  );
}
