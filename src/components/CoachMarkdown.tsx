import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface CoachMarkdownProps {
  content: string;
  streaming?: boolean;
}

export function CoachMarkdown({ content, streaming = false }: CoachMarkdownProps) {
  return (
    <div className="coach-markdown text-xs leading-relaxed text-[#171717]">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="mt-2.5 mb-1.5 text-[13px] font-bold text-[#171717] first:mt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-2.5 mb-1 text-[12.5px] font-bold text-[#171717] first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2 mb-1 text-xs font-semibold text-[#0f766e] first:mt-0">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
          ul: ({ children }) => (
            <ul className="my-1.5 list-disc space-y-1 pl-4 first:mt-0 last:mb-0">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="my-1.5 list-decimal space-y-1 pl-4 first:mt-0 last:mb-0">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[#171717]">{children}</strong>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 border-l-2 border-[#0f766e]/50 bg-[#faf9f6] py-1 pr-2.5 pl-3 text-[#57534e]">
              {children}
            </blockquote>
          ),
          pre: ({ children }) => (
            <pre className="my-2 overflow-x-auto rounded-lg border border-[#e5e5e0] bg-[#171717] p-2.5 font-mono text-[11px] leading-relaxed text-[#faf9f6]">
              {children}
            </pre>
          ),
          code: ({ className, children }) => {
            const isBlock = Boolean(className);
            if (isBlock) {
              return <code className={className}>{children}</code>;
            }
            return (
              <code className="rounded bg-[#f0efea] px-1 py-0.5 font-mono text-[11px] text-[#0f766e]">
                {children}
              </code>
            );
          },
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto">
              <table className="w-full border-collapse border border-[#e5e5e0] text-[11px]">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-[#faf9f6]">{children}</thead>,
          th: ({ children }) => (
            <th className="border border-[#e5e5e0] px-2 py-1 text-left font-semibold text-[#171717]">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border border-[#e5e5e0] px-2 py-1 align-top text-[#292524]">
              {children}
            </td>
          ),
          hr: () => <hr className="my-2.5 border-[#e5e5e0]" />,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#0f766e] underline hover:text-[#115e59]"
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </Markdown>
      {streaming && (
        <span
          aria-hidden="true"
          className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-[#0f766e] align-middle"
        />
      )}
    </div>
  );
}
