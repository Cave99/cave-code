'use client';

import { useState, useEffect } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { UserButton } from '@clerk/nextjs';
import { Plus, LayoutGrid, Settings, Folder, Home, FileText, MessageSquare } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import { CreateProjectModal } from '@/features/projects/components/CreateProjectModal';
import { WorkspaceSwitcher } from '@/features/projects/components/WorkspaceSwitcher';
import { SettingsModal } from '@/features/settings/components/SettingsModal';
import { useSettings } from '@/features/settings/hooks/useSettings';
import { ProjectProvider, useProjectContext } from '@/context/ProjectContext';
import { Id } from '@/convex/_generated/dataModel';

function ProjectsSidebar() {
    const { activeWorkspaceId, setActiveWorkspaceId } = useProjectContext();
    const workspaces = useQuery(api.workspaces.list);
    const allProjects = useQuery(api.projects.listAll);
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [createMode, setCreateMode] = useState<'workspace' | 'project'>('project');
    const [hoveredProjectId, setHoveredProjectId] = useState<string | null>(null);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const { settings, updateSettings } = useSettings();

    // Auto-select first workspace if none active
    useEffect(() => {
        if (!activeWorkspaceId && workspaces && workspaces.length > 0) {
            setActiveWorkspaceId(workspaces[0]._id);
        }
    }, [activeWorkspaceId, workspaces, setActiveWorkspaceId]);

    // Filter projects for active workspace
    const activeProjects = (allProjects || []).filter((p: typeof allProjects[0]) => p.workspaceId === activeWorkspaceId);

    const handleCreateWorkspace = () => {
        setCreateMode('workspace');
        setIsCreateModalOpen(true);
    };

    const handleCreateProject = () => {
        setCreateMode('project');
        setIsCreateModalOpen(true);
    };

    const handleWorkspaceCreated = (id: Id<"workspaces">) => {
        setActiveWorkspaceId(id);
        setIsCreateModalOpen(false);
    };

    return (
        <div className="w-[260px] flex flex-col bg-background/50 border-r border-border backdrop-blur-xl h-full">
            {/* 1. Workspace Switcher */}
            <WorkspaceSwitcher
                activeWorkspaceId={activeWorkspaceId}
                workspaces={workspaces || []}
                onSelect={setActiveWorkspaceId}
                onCreate={handleCreateWorkspace}
            />

            {/* 2. Navigation */}
            <div className="px-3 py-2 border-b border-border space-y-1">
                <Link href="/home">
                    <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted hover:text-foreground hover:bg-white/5 rounded-md cursor-pointer transition-colors">
                        <Home className="w-4 h-4" />
                        <span>Back to Home</span>
                    </div>
                </Link>
                <Link href="/chat">
                    <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted hover:text-foreground hover:bg-white/5 rounded-md cursor-pointer transition-colors">
                        <MessageSquare className="w-4 h-4" />
                        <span>Chat</span>
                    </div>
                </Link>
                <Link href="/notes">
                    <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted hover:text-foreground hover:bg-white/5 rounded-md cursor-pointer transition-colors">
                        <FileText className="w-4 h-4" />
                        <span>Notes</span>
                    </div>
                </Link>
            </div>

            {/* 3. Projects List (Scoped) */}
            <div className="flex-1 overflow-y-auto px-3 py-2 custom-scrollbar">
                <div className="flex items-center justify-between mb-2 px-2">
                    <h3 className="text-xs font-semibold text-muted uppercase tracking-wider">Projects</h3>
                    <button
                        onClick={handleCreateProject}
                        className="p-1 text-muted hover:text-foreground hover:bg-white/10 rounded transition-colors"
                        title="Create Project"
                    >
                        <Plus className="w-3.5 h-3.5" />
                    </button>
                </div>

                <div className="space-y-0.5">
                    {(!activeWorkspaceId) ? (
                        <div className="px-4 py-8 text-center">
                            <p className="text-xs text-muted mb-3">No workspace selected</p>
                        </div>
                    ) : activeProjects.length === 0 ? (
                        <div className="px-2 py-4 text-center">
                            <p className="text-xs text-muted mb-3">No projects yet</p>
                            <button
                                onClick={handleCreateProject}
                                className="text-xs bg-blue-600/10 text-blue-400 px-3 py-1.5 rounded-md hover:bg-blue-600/20 transition-colors"
                            >
                                <Plus className="w-3 h-3 inline mr-1" />
                                Add Project
                            </button>
                        </div>
                    ) : (
                        activeProjects.map((project: typeof activeProjects[0]) => (
                            <Link key={project._id} href={`/projects/${project._id}`}>
                                <div
                                    className="group flex items-center gap-2 px-2 py-1.5 text-sm text-muted hover:text-foreground hover:bg-white/5 rounded-md cursor-pointer transition-colors relative"
                                    onMouseEnter={() => setHoveredProjectId(project._id)}
                                    onMouseLeave={() => setHoveredProjectId(null)}
                                >
                                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: project.color || '#64748b' }} />
                                    <span className="truncate flex-1">{project.name}</span>

                                    {hoveredProjectId === project._id && (
                                        <button className="opacity-0 group-hover:opacity-100 p-1 hover:bg-white/10 rounded">
                                            <Settings className="w-3 h-3 text-muted" />
                                        </button>
                                    )}
                                </div>
                            </Link>
                        ))
                    )}
                </div>
            </div>

            {/* 3. User & Bottom Actions */}
            <div className="p-3 border-t border-border mt-auto">
                <div
                    className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-white/5 transition-colors cursor-pointer group"
                    onClick={() => setIsSettingsOpen(true)}
                >
                    <UserButton
                        appearance={{
                            elements: {
                                userButtonAvatarBox: "w-7 h-7 rounded-lg",
                            }
                        }}
                    />
                    <div className="flex flex-col">
                        <span className="text-xs font-medium text-foreground group-hover:text-blue-400 transition-colors">My Account</span>
                        <span className="text-[10px] text-muted">Manage profile</span>
                    </div>
                    <Settings className="w-4 h-4 text-muted ml-auto group-hover:rotate-90 transition-transform" />
                </div>
            </div>

            {/* Settings Modal */}
            <SettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                settings={settings}
                onUpdateSettings={updateSettings}
            />

            {/* Create Modal - Shared for now but simplified interaction */}
            <CreateProjectModal
                isOpen={isCreateModalOpen}
                onClose={() => setIsCreateModalOpen(false)}
                workspaces={workspaces || []}
                initialMode={createMode}
                initialWorkspaceId={activeWorkspaceId || undefined}
                onWorkspaceCreated={handleWorkspaceCreated}
            />
        </div>
    );
}

export default function ProjectsLayout({ children }: { children: React.ReactNode }) {
    return (
        <ProjectProvider>
            <div className="flex h-screen bg-background overflow-hidden">
                <ProjectsSidebar />
                <div className="flex-1 overflow-hidden relative">
                    {children}
                </div>
            </div>
        </ProjectProvider>
    );
}
