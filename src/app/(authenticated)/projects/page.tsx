'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Plus, Search, LayoutGrid, List } from 'lucide-react';
import { ProjectCard } from '@/features/projects/components/ProjectCard';
import { useProjects } from '@/features/projects/hooks/useProjects';
import { CreateProjectModal } from '@/features/projects/components/CreateProjectModal';
import { useProjectContext } from '@/context/ProjectContext';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';

export default function ProjectsPage() {
    const { activeWorkspaceId } = useProjectContext();
    const { projects, isLoading } = useProjects();
    const workspaces = useQuery(api.workspaces.list);
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [searchQuery, setSearchQuery] = useState('');
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

    // When no workspace is selected, show all projects as the landing/picker view
    const allProjectsView = !activeWorkspaceId;
    const activeWorkspace = workspaces?.find((w: typeof workspaces[0]) => w._id === activeWorkspaceId);

    // Filter projects - show all when no workspace selected, otherwise scoped to workspace
    const workspaceProjects = (projects || []).filter((p: typeof projects[0]) => p.workspaceId === activeWorkspaceId);
    const displayProjects = allProjectsView ? (projects || []) : workspaceProjects;

    // Add workspace info to projects for display
    const enrichedProjects = displayProjects.map((p: typeof displayProjects[0]) => {
        const workspace = workspaces?.find((w: typeof workspaces[0]) => w._id === p.workspaceId);
        return {
            ...p,
            workspaceName: workspace?.name,
            workspaceColor: workspace?.color,
        };
    });

    const filteredProjects = enrichedProjects.filter((p: typeof enrichedProjects[0]) =>
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.description?.toLowerCase().includes(searchQuery.toLowerCase())
    );

    // Header title and label based on context
    const headerTitle = allProjectsView ? 'All Projects' : (activeWorkspace?.name || 'Projects');
    const searchPlaceholder = allProjectsView ? 'Search all projects...' : `Search in ${activeWorkspace?.name || 'projects'}...`;

    return (
        <div className="flex flex-col h-full">
            {/* Header */}
            <div className="p-4 md:p-6 border-b border-border">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                    <div>
                        <div className="flex items-center gap-2 mb-1">
                            <h1 className="text-xl md:text-2xl font-bold text-foreground">{headerTitle}</h1>
                            {!allProjectsView && activeWorkspace && (
                                <span className="px-2 py-0.5 text-[10px] font-medium bg-blue-500/10 text-blue-400 rounded-full border border-blue-500/20">
                                    Workspace
                                </span>
                            )}
                        </div>
                        <p className="text-sm text-muted">
                            {filteredProjects.length} project{filteredProjects.length !== 1 ? 's' : ''}
                            {allProjectsView && ' across all workspaces'}
                        </p>
                    </div>
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => setIsCreateModalOpen(true)}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-500 transition-colors w-full sm:w-auto justify-center"
                        >
                            <Plus className="w-4 h-4" />
                            New Project
                        </button>
                    </div>
                </div>

                {/* Search & Filters */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                    <div className="relative flex-1 w-full max-w-none sm:max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={searchPlaceholder}
                            className="w-full pl-10 pr-4 py-2 bg-surface/50 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500/50 transition-all"
                        />
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-surface/50 rounded-lg self-start sm:self-auto">
                        <button
                            onClick={() => setViewMode('grid')}
                            className={`p-2 rounded-md transition-colors ${viewMode === 'grid' ? 'bg-surface-hover text-foreground' : 'text-muted hover:text-foreground'
                                }`}
                        >
                            <LayoutGrid className="w-4 h-4" />
                        </button>
                        <button
                            onClick={() => setViewMode('list')}
                            className={`p-2 rounded-md transition-colors ${viewMode === 'list' ? 'bg-surface-hover text-foreground' : 'text-muted hover:text-foreground'
                                }`}
                        >
                            <List className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Projects Grid/List */}
            <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
                {isLoading ? (
                    <div className="flex items-center justify-center h-64">
                        <div className="w-8 h-8 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
                    </div>
                ) : filteredProjects.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-64 text-center">
                        <div className="w-16 h-16 bg-surface/50 rounded-2xl flex items-center justify-center mb-4 border border-border">
                            <LayoutGrid className="w-8 h-8 text-muted/50" />
                        </div>
                        <h3 className="text-lg font-medium text-foreground mb-2">No projects yet</h3>
                        <p className="text-sm text-muted mb-4">
                            {allProjectsView
                                ? 'Create your first project to get started'
                                : <>Create your first project in <span className="font-semibold text-foreground">{activeWorkspace?.name}</span></>
                            }
                        </p>
                        <button
                            onClick={() => setIsCreateModalOpen(true)}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-500 transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            Create Project
                        </button>
                    </div>
                ) : viewMode === 'grid' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {filteredProjects.map((project: any, index: number) => (
                            <motion.div
                                key={project._id}
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: index * 0.05 }}
                            >
                                <ProjectCard project={project} />
                            </motion.div>
                        ))}
                    </div>
                ) : (
                    <div className="space-y-2">
                        {filteredProjects.map((project: any) => (
                            <ProjectCard key={project._id} project={project} />
                        ))}
                    </div>
                )}
            </div>

            {/* Create Modal */}
            <CreateProjectModal
                isOpen={isCreateModalOpen}
                onClose={() => setIsCreateModalOpen(false)}
                workspaces={workspaces || []}
                initialMode="project"
                initialWorkspaceId={activeWorkspaceId || undefined}
            />
        </div>
    );
}
