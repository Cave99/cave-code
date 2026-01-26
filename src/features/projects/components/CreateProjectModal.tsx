'use client';

import { useState, useEffect } from 'react';
import { X, Folder, Plus } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useProjects } from '@/features/projects/hooks/useProjects';
import { Id } from '@/convex/_generated/dataModel';

interface CreateProjectModalProps {
    isOpen: boolean;
    onClose: () => void;
    workspaces: any[];
    onWorkspaceCreated?: (workspaceId: Id<"workspaces">) => void;
    initialMode?: 'workspace' | 'project';
    initialWorkspaceId?: string;
}

const WORKSPACE_COLORS = [
    '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b',
    '#10b981', '#06b6d4', '#6366f1', '#84cc16', '#f97316'
];

export function CreateProjectModal({
    isOpen,
    onClose,
    workspaces,
    onWorkspaceCreated,
    initialMode = 'workspace',
    initialWorkspaceId
}: CreateProjectModalProps) {
    const { createWorkspace, createProject, isLoading } = useProjects();
    const [mode, setMode] = useState<'workspace' | 'project'>(initialMode);
    const [workspaceName, setWorkspaceName] = useState('');
    const [workspaceColor, setWorkspaceColor] = useState(WORKSPACE_COLORS[0]);
    const [projectName, setProjectName] = useState('');
    const [projectDescription, setProjectDescription] = useState('');
    const [selectedWorkspace, setSelectedWorkspace] = useState<string>(initialWorkspaceId || '');
    const [projectColor, setProjectColor] = useState(WORKSPACE_COLORS[1]);

    // Reset state when modal opens
    useEffect(() => {
        if (isOpen) {
            setMode(initialMode);
            if (initialWorkspaceId) {
                setSelectedWorkspace(initialWorkspaceId);
            }
        }
    }, [isOpen, initialMode, initialWorkspaceId]);

    const handleCreateWorkspace = async () => {
        if (!workspaceName.trim()) return;
        const workspaceId = await createWorkspace(workspaceName, undefined, workspaceColor);
        onWorkspaceCreated?.(workspaceId as Id<"workspaces">);
        setWorkspaceName('');
        setMode('project');
        setSelectedWorkspace(workspaceId as string);
    };

    const handleCreateProject = async () => {
        if (!projectName.trim() || !selectedWorkspace) return;
        await createProject(selectedWorkspace as Id<"workspaces">, projectName, projectDescription, projectColor);
        onClose();
        resetForm();
    };

    const resetForm = () => {
        setWorkspaceName('');
        setProjectName('');
        setProjectDescription('');
        setSelectedWorkspace('');
        setMode('workspace');
    };

    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                onClick={onClose}
            >
                <motion.div
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    className="bg-surface/95 backdrop-blur-xl border border-border rounded-2xl w-full max-w-md overflow-hidden shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="flex items-center justify-between p-6 border-b border-border">
                        <div className="flex items-center gap-3">
                            <Folder className="w-5 h-5 text-muted" />
                            <h2 className="text-lg font-semibold text-foreground">
                                {mode === 'workspace' ? 'Create Workspace' : 'Create Project'}
                            </h2>
                        </div>
                        <button
                            onClick={() => {
                                onClose();
                                resetForm();
                            }}
                            className="p-2 hover:bg-surface-hover rounded-lg transition-colors"
                        >
                            <X className="w-5 h-5 text-muted" />
                        </button>
                    </div>

                    {/* Content */}
                    <div className="p-6">
                        {mode === 'workspace' ? (
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-medium text-muted mb-2">Workspace Name</label>
                                    <input
                                        type="text"
                                        value={workspaceName}
                                        onChange={(e) => setWorkspaceName(e.target.value)}
                                        placeholder="e.g., Personal, Work, Side Projects"
                                        className="w-full bg-surface/50 border border-border rounded-lg px-4 py-3 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                        autoFocus
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-muted mb-2">Color</label>
                                    <div className="flex flex-wrap gap-2">
                                        {WORKSPACE_COLORS.map((color) => (
                                            <button
                                                key={color}
                                                onClick={() => setWorkspaceColor(color)}
                                                className={`w-8 h-8 rounded-lg transition-all ${workspaceColor === color
                                                    ? 'ring-2 ring-offset-2 ring-offset-surface ring-blue-500 scale-110'
                                                    : 'hover:scale-105'
                                                    }`}
                                                style={{ backgroundColor: color }}
                                            />
                                        ))}
                                    </div>
                                </div>

                                <div className="flex items-center gap-3 pt-4">
                                    <button
                                        onClick={() => setMode('project')}
                                        className="flex-1 px-4 py-2 text-sm text-muted hover:text-foreground hover:bg-surface-hover rounded-lg transition-colors"
                                    >
                                        Select Existing
                                    </button>
                                    <button
                                        onClick={handleCreateWorkspace}
                                        disabled={!workspaceName.trim() || isLoading}
                                        className="flex-1 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    >
                                        {isLoading ? 'Creating...' : 'Create Workspace'}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-medium text-muted mb-2">Workspace</label>
                                    <select
                                        value={selectedWorkspace}
                                        onChange={(e) => setSelectedWorkspace(e.target.value)}
                                        className="w-full bg-surface/50 border border-border rounded-lg px-4 py-3 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                    >
                                        <option value="">Select a workspace...</option>
                                        {workspaces.map((ws) => (
                                            <option key={ws._id} value={ws._id}>
                                                {ws.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-muted mb-2">Project Name</label>
                                    <input
                                        type="text"
                                        value={projectName}
                                        onChange={(e) => setProjectName(e.target.value)}
                                        placeholder="e.g., Website Redesign"
                                        className="w-full bg-surface/50 border border-border rounded-lg px-4 py-3 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-muted mb-2">Description (optional)</label>
                                    <textarea
                                        value={projectDescription}
                                        onChange={(e) => setProjectDescription(e.target.value)}
                                        placeholder="Brief description of the project..."
                                        className="w-full bg-surface/50 border border-border rounded-lg px-4 py-3 text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 resize-none"
                                        rows={3}
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-muted mb-2">Color</label>
                                    <div className="flex flex-wrap gap-2">
                                        {WORKSPACE_COLORS.map((color) => (
                                            <button
                                                key={color}
                                                onClick={() => setProjectColor(color)}
                                                className={`w-8 h-8 rounded-lg transition-all ${projectColor === color
                                                    ? 'ring-2 ring-offset-2 ring-offset-surface ring-blue-500 scale-110'
                                                    : 'hover:scale-105'
                                                    }`}
                                                style={{ backgroundColor: color }}
                                            />
                                        ))}
                                    </div>
                                </div>

                                <div className="flex items-center gap-3 pt-4">
                                    <button
                                        onClick={() => setMode('workspace')}
                                        className="flex-1 px-4 py-2 text-sm text-muted hover:text-foreground hover:bg-surface-hover rounded-lg transition-colors"
                                    >
                                        New Workspace
                                    </button>
                                    <button
                                        onClick={handleCreateProject}
                                        disabled={!projectName.trim() || !selectedWorkspace || isLoading}
                                        className="flex-1 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    >
                                        {isLoading ? 'Creating...' : 'Create Project'}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </motion.div>
            </motion.div>
        </AnimatePresence>
    );
}
