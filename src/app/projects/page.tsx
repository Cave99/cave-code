'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Plus, Search, LayoutGrid, List } from 'lucide-react';
import { ProjectCard } from '@/components/projects/ProjectCard';
import { useProjects } from '@/hooks/useProjects';
import { CreateProjectModal } from '@/components/projects/CreateProjectModal';
import { useProjectContext } from '@/context/ProjectContext';
import { useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';

export default function ProjectsPage() {
    const { activeWorkspaceId } = useProjectContext();
    const { projects, isLoading } = useProjects();
    const workspaces = useQuery(api.workspaces.list);
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [searchQuery, setSearchQuery] = useState('');
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

    const activeWorkspace = workspaces?.find(w => w._id === activeWorkspaceId);

    // Filter projects for active workspace
    const workspaceProjects = projects?.filter(p => p.workspaceId === activeWorkspaceId) || [];

    // Add workspace info to projects (standardizing for card component)
    const enrichedProjects = workspaceProjects.map(p => ({
        ...p,
        workspaceName: activeWorkspace?.name,
        workspaceColor: activeWorkspace?.color,
    }));

    const filteredProjects = enrichedProjects.filter((p) =>
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.description?.toLowerCase().includes(searchQuery.toLowerCase())
    );

    if (!activeWorkspaceId) {
        return (
            <div className="flex flex-col items-center justify-center h-full text-center p-6">
                <div className="w-16 h-16 bg-surface/50 rounded-2xl flex items-center justify-center mb-4 border border-border">
                    <LayoutGrid className="w-8 h-8 text-muted/50" />
                </div>
                <h3 className="text-lg font-medium text-foreground mb-2">No Workspace Selected</h3>
                <p className="text-sm text-muted mb-4 max-w-sm">
                    Select a workspace from the sidebar menu to view its projects, or create a new one.
                </p>
            </div>
        );
    }

    return (
        <div className="flex flex-col h-full">
            {/* Header */}
            <div className="p-6 border-b border-border">
                <div className="flex items-center justify-between mb-6">
                    <div>
                        <div className="flex items-center gap-2 mb-1">
                            <h1 className="text-2xl font-bold text-foreground">{activeWorkspace?.name || 'Projects'}</h1>
                            {activeWorkspace && (
                                <span className="px-2 py-0.5 text-[10px] font-medium bg-blue-500/10 text-blue-400 rounded-full border border-blue-500/20">
                                    Workspace
                                </span>
                            )}
                        </div>
                        <p className="text-sm text-muted">
                            {filteredProjects.length} project{filteredProjects.length !== 1 ? 's' : ''}
                        </p>
                    </div>
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => setIsCreateModalOpen(true)}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-500 transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            New Project
                        </button>
                    </div>
                </div>

                {/* Search & Filters */}
                <div className="flex items-center gap-4">
                    <div className="relative flex-1 max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={`Search in ${activeWorkspace?.name || 'projects'}...`}
                            className="w-full pl-10 pr-4 py-2 bg-surface/50 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500/50 transition-all"
                        />
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-surface/50 rounded-lg">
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
                        <p className="text-sm text-muted mb-4">Create your first project in <span className="font-semibold text-foreground">{activeWorkspace?.name}</span></p>
                        <button
                            onClick={() => setIsCreateModalOpen(true)}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-500 transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            Create Project
                        </button>
                    </div>
                ) : viewMode === 'grid' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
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
                initialWorkspaceId={activeWorkspaceId}
            />
        </div>
    );
}
