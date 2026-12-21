import { lazy, Suspense } from 'react';

const Markdown = lazy(async () => ({ default: (await import('./CoachMarkdown')).CoachMarkdown }));

export function CoachMarkdown(props: { content: string; streaming?: boolean }) {
  return (
    <Suspense fallback={<div className="whitespace-pre-wrap text-xs">{props.content}</div>}>
      <Markdown {...props} />
    </Suspense>
  );
}
