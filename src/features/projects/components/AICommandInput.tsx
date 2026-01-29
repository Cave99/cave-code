'use client';

import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, Send, Loader2, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAIAssistant } from '@/features/projects/hooks/useAIAssistant';

interface AICommandInputProps {
    projectId: string;
    onTaskGenerated?: () => void;
}

const PRESET_COMMANDS = [
    "Create tasks for implementing user authentication",
    "Break down the feature: dashboard analytics",
    "Add tasks for fixing bugs in the payment flow",
    "Plan tasks for API integration with Stripe",
];

export function AICommandInput({ projectId, onTaskGenerated }: AICommandInputProps) {
    const [input, setInput] = useState('');
    const [showPresets, setShowPresets] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const { isGenerating, generateTasks, analyzeRequirements } = useAIAssistant();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    // Close presets when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setShowPresets(false);
            }
        };

        if (showPresets) {
            document.addEventListener('mousedown', handleClickOutside);
            return () => document.removeEventListener('mousedown', handleClickOutside);
        }
    }, [showPresets]);

    // Consultation State
    const [showConsultation, setShowConsultation] = useState(false);
    const [clarifyingQuestions, setClarifyingQuestions] = useState<string[]>([]);
    const [answers, setAnswers] = useState<string[]>([]);
    const [taskCount, setTaskCount] = useState(5);
    const [currentStep, setCurrentStep] = useState<'initial' | 'analyzing' | 'consultation' | 'generating'>('initial');

    const handleInitialSubmit = async () => {
        if (!input.trim() || isGenerating) return;

        setError(null);
        setCurrentStep('analyzing');

        const result = await analyzeRequirements(projectId as any, input.trim());

        if (result.success && result.questions) {
            setClarifyingQuestions(result.questions);
            setAnswers(new Array(result.questions.length).fill(''));
            setCurrentStep('consultation');
            setShowConsultation(true);
        } else {
            setError(result.error || 'Failed to analyze requirements');
            setCurrentStep('initial');
        }
    };

    const handleFinalGeneration = async () => {
        setCurrentStep('generating');

        const result = await generateTasks(
            projectId as any,
            input.trim(),
            {
                questions: clarifyingQuestions,
                answers: answers
            },
            taskCount
        );

        if (result.success) {
            setInput('');
            setShowConsultation(false);
            setClarifyingQuestions([]);
            setAnswers([]);
            setCurrentStep('initial');
            onTaskGenerated?.();
        } else {
            setError(result.error || 'Failed to generate tasks');
            setCurrentStep('consultation');
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleInitialSubmit();
        }
    };

    return (
        <div ref={containerRef} className="relative">
            <AnimatePresence>
                {showPresets && !input && (
                    <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="absolute bottom-full left-0 right-0 mb-2 p-3 bg-surface/80 backdrop-blur-xl border border-border rounded-xl"
                    >
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <p className="text-[10px] text-muted">Try asking AI to create tasks:</p>
                            <button
                                onClick={() => setShowPresets(false)}
                                className="p-1 hover:bg-surface-hover rounded-full text-muted hover:text-foreground transition-colors"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {PRESET_COMMANDS.map((cmd) => (
                                <button
                                    key={cmd}
                                    onClick={() => {
                                        setInput(cmd);
                                        setShowPresets(false);
                                        textareaRef.current?.focus();
                                    }}
                                    className="px-2 py-1 text-xs bg-surface-hover hover:bg-surface-hover/80 rounded-lg text-muted hover:text-foreground transition-colors"
                                >
                                    {cmd}
                                </button>
                            ))}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Main Input Field */}
            <div className={`
                relative flex items-center gap-2 bg-surface/50 border rounded-2xl p-2 transition-all
                ${currentStep !== 'initial' ? 'border-blue-500/50' : error ? 'border-red-500/50' : 'border-border focus-within:border-blue-500/30'}
            `}>
                <div className="p-2 rounded-xl bg-gradient-to-br from-purple-500/10 to-blue-500/10">
                    <Sparkles className="w-5 h-5 text-purple-400" />
                </div>

                <textarea
                    ref={textareaRef}
                    value={input}
                    onChange={(e) => {
                        setInput(e.target.value);
                        setShowPresets(false);
                        setError(null);
                    }}
                    onKeyDown={handleKeyDown}
                    onFocus={() => setShowPresets(false)}
                    placeholder="Describe what you need to accomplish..."
                    className="flex-1 bg-transparent border-none focus:ring-0 text-foreground placeholder-neutral-500 resize-none py-3 px-2 min-h-[52px] max-h-[120px]"
                    rows={1}
                    disabled={currentStep !== 'initial'}
                />

                <button
                    onClick={handleInitialSubmit}
                    disabled={!input.trim() || currentStep !== 'initial'}
                    className={`
                        p-3 rounded-xl transition-all shrink-0
                        ${!input.trim() || currentStep !== 'initial'
                            ? 'bg-surface text-muted cursor-not-allowed'
                            : 'bg-gradient-to-r from-purple-600 to-blue-600 text-white hover:from-purple-500 hover:to-blue-500'
                        }
                    `}
                >
                    {currentStep === 'analyzing' ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                        <Send className="w-5 h-5" />
                    )}
                </button>
            </div>

            {/* Error Message */}
            {error && (
                <p className="text-[10px] text-center text-red-500 pt-2 animate-pulse">
                    {error}
                </p>
            )}

            {/* Consultation Modal */}
            {mounted && createPortal(
                <AnimatePresence>
                    {showConsultation && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                            <motion.div
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.95 }}
                                className="w-full max-w-lg bg-surface border border-border rounded-2xl shadow-xl overflow-hidden"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="p-6 space-y-6">
                                    <div className="space-y-2">
                                        <h3 className="text-lg font-semibold flex items-center gap-2">
                                            <Sparkles className="w-5 h-5 text-purple-400" />
                                            Refining Your Plan
                                        </h3>
                                        <p className="text-sm text-muted">
                                            I have a few questions to better understand your needs before creating the tasks.
                                        </p>
                                    </div>

                                    <div className="space-y-4">
                                        {clarifyingQuestions.map((question, index) => (
                                            <div key={index} className="space-y-2">
                                                <label className="text-sm font-medium text-foreground/80">
                                                    {question}
                                                </label>
                                                <input
                                                    type="text"
                                                    value={answers[index]}
                                                    onChange={(e) => {
                                                        const newAnswers = [...answers];
                                                        newAnswers[index] = e.target.value;
                                                        setAnswers(newAnswers);
                                                    }}
                                                    className="w-full px-3 py-2 bg-surface-hover border border-border/50 rounded-lg text-sm focus:outline-none focus:border-blue-500/50 focus:bg-surface"
                                                    placeholder="Your answer..."
                                                />
                                            </div>
                                        ))}
                                    </div>

                                    {error && (
                                        <p className="text-xs text-center text-red-500 animate-pulse">
                                            {error}
                                        </p>
                                    )}

                                    <div className="space-y-2">
                                        <label className="text-sm font-medium text-foreground/80">
                                            How many tasks should be generated? ({taskCount})
                                        </label>
                                        <input
                                            type="range"
                                            min="1"
                                            max="15"
                                            value={taskCount}
                                            onChange={(e) => setTaskCount(parseInt(e.target.value))}
                                            className="w-full active:cursor-grabbing"
                                        />
                                        <div className="flex justify-between text-xs text-muted">
                                            <span>1 task</span>
                                            <span>15 tasks</span>
                                        </div>
                                    </div>

                                    <div className="flex gap-3 pt-2">
                                        <button
                                            onClick={() => {
                                                setShowConsultation(false);
                                                setCurrentStep('initial');
                                            }}
                                            className="flex-1 px-4 py-2 text-sm text-muted hover:text-foreground transition-colors"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            onClick={handleFinalGeneration}
                                            disabled={currentStep === 'generating'}
                                            className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-gradient-to-r from-purple-600 to-blue-600 text-white rounded-lg hover:from-purple-500 hover:to-blue-500 transition-all disabled:opacity-50"
                                        >
                                            {currentStep === 'generating' ? (
                                                <>
                                                    <Loader2 className="w-4 h-4 animate-spin" />
                                                    Generating...
                                                </>
                                            ) : (
                                                <>
                                                    Generate Plan
                                                    <Send className="w-4 h-4" />
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </motion.div>
                        </div>
                    )}
                </ AnimatePresence>,
                document.body
            )}
        </div>
    );
}
