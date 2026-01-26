import { useState } from 'react';
import { UserSettings, AIContextSettings } from '@/features/settings/hooks/useSettings';
import { Check } from 'lucide-react';

interface AITaskContextTabProps {
    settings: UserSettings;
    onUpdate: (updates: Partial<UserSettings>) => void;
}

const STATUS_OPTIONS = [
    { value: 'todo', label: 'Todo' },
    { value: 'in_progress', label: 'In Progress' },
    { value: 'review', label: 'In Review' },
    { value: 'done', label: 'Done' },
    { value: 'cancelled', label: 'Cancelled' },
];

const PRIORITY_OPTIONS = [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
    { value: 'urgent', label: 'Urgent' },
];

export function AITaskContextTab({ settings, onUpdate }: AITaskContextTabProps) {
    const contextSettings = settings.aiContextSettings || {};

    // Defaults matching the server-side query fallback
    const includeProjectInfo = contextSettings.includeProjectInfo ?? true;
    const recentTasksCount = contextSettings.recentTasksCount ?? 3;
    const filterByStatus = contextSettings.filterByStatus || [];
    const filterByPriority = contextSettings.filterByPriority || [];
    const includeSubtasks = contextSettings.includeSubtasks ?? false;

    const handleUpdate = (updates: Partial<AIContextSettings>) => {
        onUpdate({
            aiContextSettings: {
                ...contextSettings,
                ...updates,
            },
        });
    };

    const toggleStatus = (status: string) => {
        const newStatuses = filterByStatus.includes(status)
            ? filterByStatus.filter(s => s !== status)
            : [...filterByStatus, status];
        handleUpdate({ filterByStatus: newStatuses });
    };

    const togglePriority = (priority: string) => {
        const newPriorities = filterByPriority.includes(priority)
            ? filterByPriority.filter(p => p !== priority)
            : [...filterByPriority, priority];
        handleUpdate({ filterByPriority: newPriorities });
    };

    return (
        <div className="space-y-6">
            <div>
                <h3 className="text-sm font-semibold text-foreground mb-1">AI Context</h3>
                <p className="text-xs text-muted mb-4">
                    Configure what information is shared with the AI when generating tasks.
                </p>
            </div>

            {/* Project Info Toggle */}
            <div className="flex items-center justify-between p-3 border border-border rounded-xl">
                <div>
                    <span className="text-sm font-medium text-foreground">Include Project Info</span>
                    <p className="text-xs text-muted mt-0.5">Share project name and description</p>
                </div>
                <button
                    onClick={() => handleUpdate({ includeProjectInfo: !includeProjectInfo })}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/20 ${includeProjectInfo ? 'bg-blue-600' : 'bg-surface border border-input'
                        }`}
                >
                    <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${includeProjectInfo ? 'translate-x-6' : 'translate-x-1'
                            }`}
                    />
                </button>
            </div>

            {/* Recent Tasks Slider */}
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <label className="text-sm font-medium text-foreground">Recent Tasks Context</label>
                    <span className="text-xs text-muted bg-surface px-2 py-0.5 rounded border border-border">
                        {recentTasksCount} tasks
                    </span>
                </div>
                <input
                    type="range"
                    min="0"
                    max="20"
                    value={recentTasksCount}
                    onChange={(e) => handleUpdate({ recentTasksCount: parseInt(e.target.value) })}
                    className="w-full accent-blue-600 h-2 bg-surface rounded-lg appearance-none cursor-pointer border border-border"
                />
                <p className="text-xs text-muted">
                    Number of recently updated tasks to include as context. Set to 0 to disable.
                </p>
            </div>

            {/* Status Filters */}
            <div className="space-y-2">
                <label className="text-xs font-medium text-muted">Filter Recent Tasks by Status</label>
                <div className="flex flex-wrap gap-2">
                    {STATUS_OPTIONS.map((status) => {
                        const isSelected = filterByStatus.includes(status.value);
                        return (
                            <button
                                key={status.value}
                                onClick={() => toggleStatus(status.value)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${isSelected
                                    ? 'bg-blue-600/10 text-blue-400 border-blue-500/20'
                                    : 'bg-surface text-muted border-border hover:border-foreground/20'
                                    }`}
                            >
                                {status.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Priority Filters */}
            <div className="space-y-2">
                <label className="text-xs font-medium text-muted">Filter Recent Tasks by Priority</label>
                <div className="flex flex-wrap gap-2">
                    {PRIORITY_OPTIONS.map((priority) => {
                        const isSelected = filterByPriority.includes(priority.value);
                        return (
                            <button
                                key={priority.value}
                                onClick={() => togglePriority(priority.value)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${isSelected
                                    ? 'bg-blue-600/10 text-blue-400 border-blue-500/20'
                                    : 'bg-surface text-muted border-border hover:border-foreground/20'
                                    }`}
                            >
                                {priority.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Include Subtasks Toggle */}
            <div className="flex items-center justify-between p-3 border border-border rounded-xl">
                <div>
                    <span className="text-sm font-medium text-foreground">Include Subtasks</span>
                    <p className="text-xs text-muted mt-0.5">Include subtasks in recent task context</p>
                </div>
                <button
                    onClick={() => handleUpdate({ includeSubtasks: !includeSubtasks })}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/20 ${includeSubtasks ? 'bg-blue-600' : 'bg-surface border border-input'
                        }`}
                >
                    <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${includeSubtasks ? 'translate-x-6' : 'translate-x-1'
                            }`}
                    />
                </button>
            </div>
        </div>
    );
}
