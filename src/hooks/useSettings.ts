'use client';

import { useQuery, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark" | "system";

export interface AIContextSettings {
    includeProjectInfo?: boolean;
    recentTasksCount?: number;
    filterByStatus?: string[];
    filterByPriority?: string[];
    includeSubtasks?: boolean;
}

export interface UserSettings {
    defaultModel?: string;
    theme?: Theme;
    systemPrompt?: string;
    userName?: string;
    userProfession?: string;
    responseStyle?: string;
    aiContextSettings?: AIContextSettings;
}

export function useSettings() {
    const settings = useQuery(api.settings.get);
    const upsertMutation = useMutation(api.settings.upsert);
    const updateAIContextMutation = useMutation(api.aiSettings.updateAIContextSettings);

    const [localSettings, setLocalSettings] = useState<UserSettings>({});
    const [isLoading, setIsLoading] = useState(true);

    // Sync from Convex
    useEffect(() => {
        if (settings !== undefined) {
            setLocalSettings({
                defaultModel: settings?.defaultModel ?? undefined,
                theme: settings?.theme ?? "system",
                systemPrompt: settings?.systemPrompt ?? undefined,
                userName: settings?.userName ?? undefined,
                userProfession: settings?.userProfession ?? undefined,
                responseStyle: settings?.responseStyle ?? undefined,
                aiContextSettings: settings?.aiContextSettings ?? undefined,
            });
            setIsLoading(false);
        }
    }, [settings]);

    const updateSettings = useCallback(async (updates: Partial<UserSettings>) => {
        // Optimistic update
        setLocalSettings(prev => ({ ...prev, ...updates }));

        try {
            // Split updates: AI context vs others
            if (updates.aiContextSettings) {
                await updateAIContextMutation({ aiContextSettings: updates.aiContextSettings });
            }

            // If there are other updates, call upsert
            const { aiContextSettings, ...otherUpdates } = updates;
            if (Object.keys(otherUpdates).length > 0) {
                await upsertMutation(otherUpdates);
            }
        } catch (error) {
            console.error("Failed to save settings:", error);
            // Revert on error
            if (settings) {
                setLocalSettings({
                    defaultModel: settings.defaultModel ?? undefined,
                    theme: settings.theme ?? "system",
                    systemPrompt: settings.systemPrompt ?? undefined,
                    userName: settings.userName ?? undefined,
                    userProfession: settings.userProfession ?? undefined,
                    responseStyle: settings.responseStyle ?? undefined,
                    aiContextSettings: settings.aiContextSettings ?? undefined,
                });
            }
        }
    }, [upsertMutation, updateAIContextMutation, settings]);

    // Apply theme to document
    useEffect(() => {
        const theme = localSettings.theme ?? "system";
        const root = document.documentElement;

        if (theme === "system") {
            const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
            root.classList.toggle("dark", prefersDark);
            root.classList.toggle("light", !prefersDark);
        } else {
            root.classList.toggle("dark", theme === "dark");
            root.classList.toggle("light", theme === "light");
        }
    }, [localSettings.theme]);

    return {
        settings: localSettings,
        isLoading,
        updateSettings,
    };
}
