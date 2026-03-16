import { useAppStore } from '../lib/store';

export function ControlPanel() {
  const engine = useAppStore((state) => state.engine);
  const delta = useAppStore((state) => state.delta);
  const humanPlayerId = useAppStore((state) => state.humanPlayerId);
  const human = engine?.state.players[humanPlayerId];

  return (
    <section className="surface">
      <div className="section-heading">
        <h3>Match telemetry</h3>
        <span>Shared simulation package</span>
      </div>

      {engine ? (
        <div className="stat-grid">
          <article className="stat-card">
            <p>Phase</p>
            <strong>{engine.state.phase}</strong>
          </article>
          <article className="stat-card">
            <p>Balance</p>
            <strong>{Math.round(human?.balance ?? 0)}</strong>
          </article>
          <article className="stat-card">
            <p>Territory</p>
            <strong>{human?.territory ?? 0}</strong>
          </article>
          <article className="stat-card">
            <p>Leaderboard</p>
            <strong>{delta?.leaderboard[0]?.playerId ?? 'n/a'}</strong>
          </article>
        </div>
      ) : (
        <p className="empty-copy">The local match state appears here after launching the sandbox.</p>
      )}
    </section>
  );
}
