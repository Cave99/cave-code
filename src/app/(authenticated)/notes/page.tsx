'use client';

import { useState, useCallback } from 'react';
import { NotesSidebar, NoteEditor, NotesExplorer } from '@/features/notes/components';
import { SettingsModal } from '@/features/settings/components/SettingsModal';
import { useNotes, useNotebooks } from '@/features/notes/hooks';
import { useSettings } from '@/features/settings/hooks/useSettings';
import { Id } from '@/convex/_generated/dataModel';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';

const NOTEBOOK_COLORS = [
    "#3b82f6", // blue
    "#10b981", // green
    "#f59e0b", // amber
    "#ef4444", // red
    "#8b5cf6", // violet
    "#ec4899", // pink
];

export default function NotesPage() {
    const [currentNoteId, setCurrentNoteId] = useState<Id<"notes">>();
    const [currentNotebookId, setCurrentNotebookId] = useState<Id<"notebooks">>();
    const [currentTag, setCurrentTag] = useState<string>();
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [isCreateNotebookOpen, setIsCreateNotebookOpen] = useState(false);
    const [newNotebookName, setNewNotebookName] = useState("");
    const [selectedColor, setSelectedColor] = useState(NOTEBOOK_COLORS[0]);
    const [showExplorer, setShowExplorer] = useState(true);

    const { settings, updateSettings } = useSettings();
    const { 
        notes, 
        createNote, 
        deleteNote, 
    } = useNotes(currentNotebookId);
    const {
        createNotebook,
    } = useNotebooks();
    const allTags = useQuery(api.notes.getAllTags);
    const notebooks = useQuery(api.notes.listNotebooks);

    const handleCreateNote = useCallback(async () => {
        const newNoteId = await createNote("Untitled Note", "", [], currentNotebookId);
        if (newNoteId) {
            setCurrentNoteId(newNoteId);
            setShowExplorer(false);
        }
    }, [createNote, currentNotebookId]);

    const handleCreateNotebook = useCallback(() => {
        setIsCreateNotebookOpen(true);
        setNewNotebookName("");
        setSelectedColor(NOTEBOOK_COLORS[0]);
    }, []);

    const handleSubmitNotebook = useCallback(async () => {
        if (newNotebookName.trim()) {
            await createNotebook(newNotebookName.trim(), selectedColor);
            setIsCreateNotebookOpen(false);
            setNewNotebookName("");
        }
    }, [createNotebook, newNotebookName, selectedColor]);

    const handleDeleteNote = useCallback(async (noteId: Id<"notes">) => {
        if (confirm("Are you sure you want to delete this note?")) {
            await deleteNote(noteId);
            if (currentNoteId === noteId) {
                setCurrentNoteId(undefined);
            }
        }
    }, [deleteNote, currentNoteId]);

    const handleNotebookSelect = useCallback((notebookId: Id<"notebooks"> | undefined) => {
        setCurrentNotebookId(notebookId);
        setCurrentNoteId(undefined);
        setShowExplorer(false);
    }, []);

    const handleTagSelect = useCallback((tag: string | undefined) => {
        setCurrentTag(tag);
        setCurrentNoteId(undefined);
        setShowExplorer(false);
    }, []);

    const handleShowExplorer = useCallback(() => {
        setShowExplorer(true);
        setCurrentNoteId(undefined);
        setCurrentNotebookId(undefined);
        setCurrentTag(undefined);
        setSearchQuery("");
    }, []);

    const handleNoteSelect = useCallback((noteId: Id<"notes"> | undefined) => {
        setCurrentNoteId(noteId);
        setShowExplorer(false);
    }, []);

    const currentNote = notes?.find((n: { _id: Id<"notes"> }) => n._id === currentNoteId);

    return (
        <div className="flex h-screen bg-background text-foreground overflow-hidden font-sans">
            <NotesSidebar
                currentNoteId={currentNoteId}
                currentNotebookId={currentNotebookId}
                currentTag={currentTag}
                showExplorer={showExplorer}
                onNoteSelect={handleNoteSelect}
                onNotebookSelect={handleNotebookSelect}
                onTagSelect={handleTagSelect}
                onShowExplorer={handleShowExplorer}
                onDeleteNote={handleDeleteNote}
                onSettingsClick={() => setIsSettingsOpen(true)}
                onCreateNote={handleCreateNote}
                onCreateNotebook={handleCreateNotebook}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                isOpen={isSidebarOpen}
                onClose={() => setIsSidebarOpen(false)}
            />

            <SettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                settings={settings}
                onUpdateSettings={updateSettings}
            />

            {/* Create Notebook Modal */}
            {isCreateNotebookOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-surface border border-border rounded-2xl p-6 w-full max-w-md mx-4 shadow-2xl">
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-lg font-semibold text-foreground">Create New Notebook</h2>
                            <button
                                onClick={() => setIsCreateNotebookOpen(false)}
                                className="p-1 hover:bg-surface-hover rounded-lg transition-colors"
                            >
                                <X className="w-5 h-5 text-muted" />
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-muted mb-2">
                                    Notebook Name
                                </label>
                                <input
                                    type="text"
                                    value={newNotebookName}
                                    onChange={(e) => setNewNotebookName(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            handleSubmitNotebook();
                                        } else if (e.key === 'Escape') {
                                            setIsCreateNotebookOpen(false);
                                        }
                                    }}
                                    placeholder="Enter notebook name..."
                                    className="w-full px-4 py-2.5 bg-background border border-border rounded-xl text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500/50 transition-all"
                                    autoFocus
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-muted mb-2">
                                    Color
                                </label>
                                <div className="flex gap-2 flex-wrap">
                                    {NOTEBOOK_COLORS.map((color) => (
                                        <button
                                            key={color}
                                            onClick={() => setSelectedColor(color)}
                                            className={`w-10 h-10 rounded-xl transition-all ${selectedColor === color ? 'ring-2 ring-white ring-offset-2 ring-offset-surface scale-110' : 'hover:scale-105'}`}
                                            style={{ backgroundColor: color }}
                                        />
                                    ))}
                                </div>
                            </div>

                            <div className="flex gap-3 pt-2">
                                <button
                                    onClick={() => setIsCreateNotebookOpen(false)}
                                    className="flex-1 px-4 py-2.5 border border-border rounded-xl text-muted hover:bg-surface-hover transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleSubmitNotebook}
                                    disabled={!newNotebookName.trim()}
                                    className="flex-1 px-4 py-2.5 bg-blue-500 hover:bg-blue-600 disabled:bg-blue-500/50 disabled:cursor-not-allowed rounded-xl text-white font-medium transition-colors"
                                >
                                    Create
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <main className="flex-1 flex flex-col relative w-full h-full transition-all duration-300">
                <button
                    onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                    className="md:hidden fixed top-4 left-4 z-40 p-2 bg-surface/80 backdrop-blur-xl border border-border rounded-lg hover:bg-surface-hover transition-colors"
                >
                    {isSidebarOpen ? <PanelLeftClose className="w-5 h-5" /> : <PanelLeftOpen className="w-5 h-5" />}
                </button>

                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    {currentNote ? (
                        <NoteEditor noteId={currentNote._id} />
                    ) : showExplorer ? (
                        <NotesExplorer
                            notebooks={notebooks}
                            notes={notes}
                            allTags={allTags}
                            onNotebookSelect={handleNotebookSelect}
                            onNoteSelect={handleNoteSelect}
                            onTagSelect={handleTagSelect}
                            onCreateNote={handleCreateNote}
                            onCreateNotebook={handleCreateNotebook}
                            onNotebookMenuOpen={() => {}}
                        />
                    ) : (
                        <NotesExplorer
                            notebooks={notebooks}
                            notes={notes}
                            allTags={allTags}
                            onNotebookSelect={handleNotebookSelect}
                            onNoteSelect={handleNoteSelect}
                            onTagSelect={handleTagSelect}
                            onCreateNote={handleCreateNote}
                            onCreateNotebook={handleCreateNotebook}
                            onNotebookMenuOpen={() => {}}
                        />
                    )}
                </div>
            </main>
        </div>
    );
}
