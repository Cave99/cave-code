'use client';

import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { Id } from '../../convex/_generated/dataModel';

interface ProjectContextType {
    activeWorkspaceId: string | null;
    setActiveWorkspaceId: (id: string | null) => void;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export function ProjectProvider({ children }: { children: ReactNode }) {
    const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);

    // Initialize from localStorage if available
    useEffect(() => {
        const saved = localStorage.getItem('cave-active-workspace');
        if (saved) {
            setActiveWorkspaceId(saved);
        }
    }, []);

    // Persist to localStorage
    const handleSetWorkspace = (id: string | null) => {
        setActiveWorkspaceId(id);
        if (id) {
            localStorage.setItem('cave-active-workspace', id);
        } else {
            localStorage.removeItem('cave-active-workspace');
        }
    };

    return (
        <ProjectContext.Provider value={{
            activeWorkspaceId,
            setActiveWorkspaceId: handleSetWorkspace
        }}>
            {children}
        </ProjectContext.Provider>
    );
}

export function useProjectContext() {
    const context = useContext(ProjectContext);
    if (context === undefined) {
        throw new Error('useProjectContext must be used within a ProjectProvider');
    }
    return context;
}
