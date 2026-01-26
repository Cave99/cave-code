'use client';

import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, Plus, Check, Settings, Folder } from 'lucide-react';
import { Id } from '../../../convex/_generated/dataModel';

interface Workspace {
    _id: Id<"workspaces">;
    name: string;
    color?: string;
    userId: string;
}

interface WorkspaceSwitcherProps {
    activeWorkspaceId: string | null;
    workspaces: Workspace[];
    onSelect: (id: string) => void;
    onCreate: () => void;
}

export function WorkspaceSwitcher({ activeWorkspaceId, workspaces, onSelect, onCreate }: WorkspaceSwitcherProps) {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    const activeWorkspace = workspaces.find(w => w._id === activeWorkspaceId);

    // Close on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen]);

    return (
        <div className="relative p-4" ref={containerRef}>
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-surface-hover transition-colors group"
            >
                <div className="flex items-center gap-3 overflow-hidden">
                    <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-white font-medium"
                        style={{ backgroundColor: activeWorkspace?.color || '#3b82f6' }}
                    >
                        {activeWorkspace ? activeWorkspace.name.charAt(0).toUpperCase() : '?'}
                    </div>
                    <div className="flex flex-col items-start overflow-hidden">
                        <span className="text-sm font-semibold text-foreground truncate w-full text-left">
                            {activeWorkspace?.name || 'Select Workspace'}
                        </span>
                        <span className="text-xs text-muted truncate">Workspace</span>
                    </div>
                </div>
                <ChevronDown className={`w-4 h-4 text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ opacity: 0, y: -10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.95 }}
                        className="absolute top-[80px] left-4 right-4 bg-surface backdrop-blur-xl border border-border rounded-xl shadow-xl z-50 overflow-hidden"
                    >
                        {/* Workspace List */}
                        <div className="p-2 max-h-[300px] overflow-y-auto custom-scrollbar">
                            <h3 className="text-xs font-semibold text-muted px-2 py-1 mb-1">My Workspaces</h3>
                            {workspaces.map((ws) => (
                                <button
                                    key={ws._id}
                                    onClick={() => {
                                        onSelect(ws._id);
                                        setIsOpen(false);
                                    }}
                                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5 transition-colors group"
                                >
                                    <div className="relative">
                                        <div
                                            className="w-6 h-6 rounded flex items-center justify-center text-white text-xs font-medium"
                                            style={{ backgroundColor: ws.color || '#6b7280' }}
                                        >
                                            {ws.name.charAt(0).toUpperCase()}
                                        </div>
                                        {activeWorkspaceId === ws._id && (
                                            <div className="absolute -bottom-1 -right-1 bg-background rounded-full p-0.5 border border-border">
                                                <Check className="w-2 h-2 text-green-500" />
                                            </div>
                                        )}
                                    </div>
                                    <span className={`text-sm flex-1 text-left truncate ${activeWorkspaceId === ws._id ? 'text-foreground font-medium' : 'text-muted group-hover:text-foreground'
                                        }`}>
                                        {ws.name}
                                    </span>
                                </button>
                            ))}
                        </div>

                        {/* Actions */}
                        <div className="p-2 border-t border-border bg-background/50">
                            <button
                                onClick={() => {
                                    onCreate();
                                    setIsOpen(false);
                                }}
                                className="w-full flex items-center gap-2 px-2 py-1.5 text-sm text-muted hover:text-foreground hover:bg-white/5 rounded-lg transition-colors"
                            >
                                <Plus className="w-4 h-4" />
                                Create Workspace
                            </button>
                            {activeWorkspace && (
                                <button className="w-full flex items-center gap-2 px-2 py-1.5 text-sm text-muted hover:text-foreground hover:bg-white/5 rounded-lg transition-colors">
                                    <Settings className="w-4 h-4" />
                                    Manage Workspace
                                </button>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
