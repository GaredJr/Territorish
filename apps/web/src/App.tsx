import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Link,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import clsx from 'clsx';

import { MODE_PRESETS, REGIONS } from '@territorish/config';

import { ControlPanel } from './components/control-panel';
import { FeedPanel } from './components/feed-panel';
import { PixiBoard } from './components/pixi-board';
import { createGuestSession, getQueues } from './lib/api';
import { useAppStore } from './lib/store';

function RootLayout() {
  const { location } = useRouterState();
  const session = useAppStore((state) => state.session);

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Grid conquest prototype</p>
          <h1>Territorish</h1>
        </div>
        <nav className="nav">
          <Link to="/" className={clsx('nav-link', location.pathname === '/' && 'active')}>
            Command
          </Link>
          <Link
            to="/sandbox"
            className={clsx('nav-link', location.pathname === '/sandbox' && 'active')}
          >
            Sandbox
          </Link>
        </nav>
        <div className="session-chip">
          {session ? `${session.player.displayName} online` : 'Guest session pending'}
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}

function HomePage() {
  const navigate = useNavigate();
  const displayName = useAppStore((state) => state.displayName);
  const setDisplayName = useAppStore((state) => state.setDisplayName);
  const setSession = useAppStore((state) => state.setSession);
  const session = useAppStore((state) => state.session);

  const queuesQuery = useQuery({
    queryKey: ['queues'],
    queryFn: getQueues,
  });

  const guestMutation = useMutation({
    mutationFn: async () => createGuestSession(displayName || 'Commander'),
    onSuccess: (guest) => {
      setSession(guest);
    },
  });

  return (
    <div className="home-grid">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">Authoritative multiplayer strategy</p>
          <h2>Lobby flow, bots, realtime deltas, and a playable offline board in one repo.</h2>
          <p className="lede">
            The frontend is wired for the Fastify and WebSocket backend, but it also ships with a
            local sandbox so the game loop stays usable before the full server is deployed.
          </p>
        </div>
        <div className="hero-actions">
          <label className="field">
            <span>Pilot name</span>
            <input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Commander"
              maxLength={24}
            />
          </label>
          <div className="button-row">
            <button
              className="primary-button"
              onClick={() => guestMutation.mutate()}
              disabled={guestMutation.isPending}
            >
              {session ? 'Refresh session' : 'Create guest session'}
            </button>
            <button
              className="secondary-button"
              onClick={() => navigate({ to: '/sandbox' })}
            >
              Open sandbox
            </button>
          </div>
        </div>
      </section>

      <section className="surface">
        <div className="section-heading">
          <h3>Public queues</h3>
          <span>{queuesQuery.isSuccess ? 'Live from backend' : 'Waiting for backend'}</span>
        </div>
        <div className="queue-grid">
          {Object.values(MODE_PRESETS)
            .filter((preset) => preset.publicQueue)
            .map((preset) => {
              const queue = queuesQuery.data?.find((entry) => entry.mode === preset.id);
              return (
                <article className="queue-card" key={preset.id}>
                  <p className="queue-card__mode">{preset.label}</p>
                  <h4>{preset.description}</h4>
                  <dl>
                    <div>
                      <dt>Max players</dt>
                      <dd>{preset.maxPlayers}</dd>
                    </div>
                    <div>
                      <dt>Queued</dt>
                      <dd>{queue?.queuedPlayers ?? 0}</dd>
                    </div>
                    <div>
                      <dt>ETA</dt>
                      <dd>{queue ? `${Math.ceil(queue.etaMs / 1000)}s` : 'offline'}</dd>
                    </div>
                  </dl>
                </article>
              );
            })}
        </div>
      </section>

      <section className="surface">
        <div className="section-heading">
          <h3>Regional routing</h3>
          <span>Configured in shared constants</span>
        </div>
        <div className="region-list">
          {REGIONS.map((region) => (
            <div className="region-pill" key={region.id}>
              {region.label}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function SandboxPage() {
  const navigate = useNavigate();
  const session = useAppStore((state) => state.session);
  const engine = useAppStore((state) => state.engine);
  const delta = useAppStore((state) => state.delta);
  const selectedCell = useAppStore((state) => state.selectedCell);
  const startSandbox = useAppStore((state) => state.startSandbox);
  const pauseSandbox = useAppStore((state) => state.pauseSandbox);
  const resumeSandbox = useAppStore((state) => state.resumeSandbox);
  const stepSandbox = useAppStore((state) => state.stepSandbox);
  const commandFromCell = useAppStore((state) => state.commandFromCell);
  const feed = useAppStore((state) => state.feed);

  const isRunning = useAppStore((state) => state.isRunning);

  return (
    <div className="sandbox-layout">
      <div className="sandbox-main surface">
        <div className="section-heading">
          <div>
            <h3>Offline sandbox</h3>
            <span>
              {engine
                ? `Tick ${delta?.tick ?? 0} · phase ${engine.state.phase}`
                : 'Launch a local bot match'}
            </span>
          </div>
          <div className="button-row">
            <button
              className="secondary-button"
              onClick={() => {
                if (!session) {
                  navigate({ to: '/' });
                  return;
                }
                startSandbox();
              }}
            >
              {engine ? 'Reset sandbox' : 'Launch sandbox'}
            </button>
            <button className="secondary-button" onClick={stepSandbox} disabled={!engine}>
              Step
            </button>
            <button
              className="secondary-button"
              onClick={isRunning ? pauseSandbox : resumeSandbox}
              disabled={!engine}
            >
              {isRunning ? 'Pause' : 'Resume'}
            </button>
          </div>
        </div>
        {engine ? (
          <PixiBoard
            engine={engine}
            deltaTick={delta?.tick ?? 0}
            selectedCell={selectedCell}
            onCellSelect={commandFromCell}
          />
        ) : (
          <div className="empty-state">
            <p>Create a guest session on the command screen, then launch the sandbox here.</p>
          </div>
        )}
      </div>

      <aside className="sidebar">
        <ControlPanel />
        <FeedPanel feed={feed} />
      </aside>
    </div>
  );
}

const rootRoute = createRootRoute({
  component: RootLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

const sandboxRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sandbox',
  component: SandboxPage,
});

const routeTree = rootRoute.addChildren([indexRoute, sandboxRoute]);

export const router = createRouter({
  routeTree,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
