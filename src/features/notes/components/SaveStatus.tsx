'use client';

import { Check, Loader2 } from 'lucide-react';

interface SaveStatusProps {
    status: 'saved' | 'saving' | 'unsaved';
}

export function SaveStatus({ status }: SaveStatusProps) {
    return (
        <div className="flex items-center gap-2 text-xs text-muted">
            {status === 'saving' && (
                <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                </>
            )}
            {status === 'saved' && (
                <>
                    <Check className="w-3.5 h-3.5 text-green-500" />
                    <span className="text-green-500">Saved</span>
                </>
            )}
            {status === 'unsaved' && (
                <>
                    <div className="w-3.5 h-3.5 rounded-full border-2 border-muted border-t-transparent animate-spin" />
                    <span>Unsaved changes</span>
                </>
            )}
        </div>
    );
}
