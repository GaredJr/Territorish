import type { FeedMessage } from '@territorish/sim';

interface FeedPanelProps {
  feed: FeedMessage[];
}

export function FeedPanel({ feed }: FeedPanelProps) {
  return (
    <section className="surface">
      <div className="section-heading">
        <h3>Command feed</h3>
        <span>System and combat events</span>
      </div>
      {feed.length ? (
        <ul className="feed-list">
          {feed.map((item, index) => (
            <li className={`feed-item feed-item--${item.severity}`} key={`${item.tick}-${index}`}>
              <span>T{item.tick}</span>
              <p>{item.message}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-copy">No events yet.</p>
      )}
    </section>
  );
}
