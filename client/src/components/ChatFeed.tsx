import { useEffect, useRef } from 'react';
import type { ChatMessage } from '@flag/shared';

export function ChatFeed({ messages, empty }: { messages: ChatMessage[]; empty?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [messages]);
  return (
    <div className="feed" ref={ref} aria-live="polite">
      {messages.length === 0 && empty && <div className="feed-empty">{empty}</div>}
      {messages.map((m) => (
        // text is a React text node → never interpreted as HTML
        <div key={m.id} className={`line ${m.kind}`}>
          {m.name && <b>{m.name}: </b>}
          {m.text}
        </div>
      ))}
    </div>
  );
}
