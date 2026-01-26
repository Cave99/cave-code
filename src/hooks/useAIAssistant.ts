'use client';

import { useMutation, useConvex } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useState, useCallback } from "react";
import { Id } from "../../convex/_generated/dataModel";

interface AITaskGenerationResult {
    success: boolean;
    milestoneId?: Id<"milestones">;
    error?: string;
}

export function useAIAssistant() {
    const [isGenerating, setIsGenerating] = useState(false);
    const [generatedTasks, setGeneratedTasks] = useState<any[] | null>(null);

    const convex = useConvex();
    const generateTasksMutation = useMutation(api.aiTasks.generateTasks);
    const bulkCreateTasksMutation = useMutation(api.aiTasks.bulkCreateTasks);

    const analyzeRequirements = useCallback(async (
        projectId: Id<"projects">,
        naturalLanguage: string
    ): Promise<{ success: boolean; questions?: string[]; error?: string }> => {
        setIsGenerating(true);
        try {
            const context = await convex.query(api.aiTasks.getTaskGenerationContext, { projectId });

            const response = await fetch('/api/projects/ai-generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    projectId,
                    naturalLanguage,
                    context,
                    phase: 'analyze'
                }),
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.error || 'Analysis failed');
            }

            const result = await response.json();
            return { success: true, questions: result.questions };
        } catch (error: any) {
            return { success: false, error: error.message };
        } finally {
            setIsGenerating(false);
        }
    }, [convex]);

    const generateTasksFromNaturalLanguage = useCallback(async (
        projectId: Id<"projects">,
        naturalLanguage: string,
        qaContext?: { questions: string[]; answers: string[] },
        numTasks?: number
    ): Promise<AITaskGenerationResult> => {
        setIsGenerating(true);
        setGeneratedTasks(null);

        try {
            // Fetch validation context
            const context = await convex.query(api.aiTasks.getTaskGenerationContext, { projectId });

            // Call the AI API to parse the natural language
            const response = await fetch('/api/projects/ai-generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    projectId,
                    naturalLanguage,
                    context,
                    phase: 'generate',
                    questions: qaContext?.questions,
                    answers: qaContext?.answers,
                    numTasks
                }),
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.error || 'AI generation failed');
            }

            const result = await response.json();

            if (result.tasks && result.milestone) {
                // Create the milestone first
                const milestoneResult = await generateTasksMutation({
                    projectId,
                    naturalLanguage,
                });

                // Create the tasks in Convex
                await bulkCreateTasksMutation({
                    milestoneId: milestoneResult.milestoneId,
                    tasks: result.tasks,
                });

                setGeneratedTasks(result.tasks);
                return { success: true, milestoneId: milestoneResult.milestoneId };
            }

            return { success: false, error: 'No tasks generated' };
        } catch (error: any) {
            return { success: false, error: error.message };
        } finally {
            setIsGenerating(false);
        }
    }, [generateTasksMutation, bulkCreateTasksMutation, convex]);

    return {
        isGenerating,
        generatedTasks,
        generateTasks: generateTasksFromNaturalLanguage,
        analyzeRequirements,
    };
}
