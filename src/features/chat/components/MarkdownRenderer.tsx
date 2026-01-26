'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Copy, Check } from 'lucide-react';
import { useState } from 'react';

interface MarkdownRendererProps {
    content: string;
}

function CodeBlock({ language, children }: { language: string | undefined; children: string }) {
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        await navigator.clipboard.writeText(children);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div className="relative group my-4">
            <div className="absolute right-2 top-2 z-10">
                <button
                    onClick={handleCopy}
                    className="p-1.5 rounded-md bg-neutral-700/50 hover:bg-neutral-600 text-neutral-300 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Copy code"
                >
                    {copied ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
                </button>
            </div>
            <SyntaxHighlighter
                style={oneDark}
                language={language || 'text'}
                PreTag="div"
                customStyle={{
                    margin: 0,
                    borderRadius: '0.5rem',
                    fontSize: '0.875rem',
                }}
            >
                {children}
            </SyntaxHighlighter>
        </div>
    );
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
    return (
        <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
                code({ node, className, children, ...props }) {
                    const match = /language-(\w+)/.exec(className || '');
                    const isInline = !match && !className;

                    if (isInline) {
                        return (
                            <code className="px-1.5 py-0.5 bg-surface rounded text-sm text-blue-500/80" {...props}>
                                {children}
                            </code>
                        );
                    }

                    return (
                        <CodeBlock language={match?.[1]}>
                            {String(children).replace(/\n$/, '')}
                        </CodeBlock>
                    );
                },
                p({ children }) {
                    return <p className="mb-4 last:mb-0">{children}</p>;
                },
                ul({ children }) {
                    return <ul className="list-disc list-inside mb-4 space-y-1">{children}</ul>;
                },
                ol({ children }) {
                    return <ol className="list-decimal list-inside mb-4 space-y-1">{children}</ol>;
                },
                li({ children }) {
                    return <li className="ml-2">{children}</li>;
                },
                h1({ children }) {
                    return <h1 className="text-2xl font-bold mb-4 mt-6 first:mt-0">{children}</h1>;
                },
                h2({ children }) {
                    return <h2 className="text-xl font-bold mb-3 mt-5 first:mt-0">{children}</h2>;
                },
                h3({ children }) {
                    return <h3 className="text-lg font-semibold mb-2 mt-4 first:mt-0">{children}</h3>;
                },
                blockquote({ children }) {
                    return (
                        <blockquote className="border-l-4 border-blue-500 pl-4 py-1 my-4 text-muted italic">
                            {children}
                        </blockquote>
                    );
                },
                a({ href, children }) {
                    return (
                        <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300 underline">
                            {children}
                        </a>
                    );
                },
                table({ children }) {
                    return (
                        <div className="overflow-x-auto my-4">
                            <table className="min-w-full border border-border rounded-lg overflow-hidden">
                                {children}
                            </table>
                        </div>
                    );
                },
                th({ children }) {
                    return <th className="bg-surface px-4 py-2 text-left font-semibold border-b border-border">{children}</th>;
                },
                td({ children }) {
                    return <td className="px-4 py-2 border-b border-border">{children}</td>;
                },
                hr() {
                    return <hr className="my-6 border-border" />;
                },
            }}
        >
            {content}
        </ReactMarkdown>
    );
}
