'use client';

import { useState, useRef } from 'react';
import { ArrowUp, Loader2 } from 'lucide-react';
import { useKanban } from '@/features/projects/hooks/useKanban';
import { Id } from '@/convex/_generated/dataModel';

interface QuickAddTaskProps {
    projectId: Id<"projects">;
    status?: string;
}

export function QuickAddTask({ projectId, status }: QuickAddTaskProps) {
    const { addTask } = useKanban(projectId);
    const [title, setTitle] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    const handleSubmit = async () => {
        if (!title.trim() || isSubmitting) return;

        setIsSubmitting(true);
        try {
            await addTask(undefined, title.trim(), undefined, (status as any) || 'todo');
            setTitle('');
            // Keep focus for rapid entry
            inputRef.current?.focus();
        } catch (error) {
            console.error('Failed to create task:', error);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSubmit();
        }
    };

    const hasContent = title.trim().length > 0;

    return (
        <div className="flex items-center gap-2 p-2 bg-transparent border border-border/50 rounded-lg focus-within:ring-1 focus-within:ring-blue-500/20 focus-within:border-blue-500/30 hover:border-border transition-all">
            <input
                ref={inputRef}
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Add Task..."
                className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted/60 focus:outline-none min-w-0"
                disabled={isSubmitting}
            />
            {isSubmitting ? (
                <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
            ) : (
                <button
                    onClick={handleSubmit}
                    disabled={!hasContent}
                    className={`
                        p-1.5 rounded-md transition-all duration-200
                        ${hasContent
                            ? 'bg-blue-500 text-white hover:bg-blue-600 shadow-sm'
                            : 'bg-surface-hover text-muted hover:text-foreground cursor-not-allowed opacity-50'}
                    `}
                >
                    <ArrowUp className="w-4 h-4" />
                </button>
            )}
        </div>
    );
}
