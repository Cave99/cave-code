'use client';

import { useState, useMemo, KeyboardEvent, useRef, useEffect } from 'react';
import { 
    Folder, 
    FolderOpen, 
    FileText, 
    Tag, 
    ChevronRight, 
    ChevronDown,
    MoreVertical,
    Plus,
    Search,
    Grid3X3,
    List,
    Clock,
    Hash,
    Sparkles,
    ArrowRight
} from 'lucide-react';
import { Id } from '@/convex/_generated/dataModel';

interface Notebook {
    _id: Id<'notebooks'>;
    name: string;
    color?: string;
    _creationTime: number;
}

interface Note {
    _id: Id<'notes'>;
    title: string;
    content: string;
    tags?: string[];
    notebookId?: Id<'notebooks'>;
    updatedAt: number;
    _creationTime: number;
}

interface NotesExplorerProps {
    notebooks: Notebook[] | undefined;
    notes: Note[] | undefined;
    allTags: string[] | undefined;
    onNotebookSelect: (id: Id<'notebooks'>) => void;
    onNoteSelect: (id: Id<'notes'>) => void;
    onTagSelect: (tag: string) => void;
    onCreateNote: () => void;
    onCreateNotebook: () => void;
    onNotebookMenuOpen: (notebookId: Id<'notebooks'>, e: React.MouseEvent) => void;
}

type ViewMode = 'grid' | 'list';
type SortOption = 'name' | 'date' | 'notes';

export function NotesExplorer({
    notebooks,
    notes,
    allTags,
    onNotebookSelect,
    onNoteSelect,
    onTagSelect,
    onCreateNote,
    onCreateNotebook,
    onNotebookMenuOpen,
}: NotesExplorerProps) {
    const [viewMode, setViewMode] = useState<ViewMode>('list');
    const [sortBy, setSortBy] = useState<SortOption>('date');
    const [searchQuery, setSearchQuery] = useState('');
    const [searchInput, setSearchInput] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const [showDropdown, setShowDropdown] = useState(false);
    const [expandedNotebooks, setExpandedNotebooks] = useState<Set<string>>(new Set());
    const searchInputRef = useRef<HTMLInputElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                dropdownRef.current && 
                !dropdownRef.current.contains(event.target as Node) &&
                searchInputRef.current &&
                !searchInputRef.current.contains(event.target as Node)
            ) {
                setShowDropdown(false);
            }
        };
        
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const toggleNotebookExpand = (notebookId: string) => {
        setExpandedNotebooks(prev => {
            const next = new Set(prev);
            if (next.has(notebookId)) {
                next.delete(notebookId);
            } else {
                next.add(notebookId);
            }
            return next;
        });
    };

    // Get recent items (2-3 per category)
    const getRecentNotebooks = (limit: number = 3) => {
        if (!notebooks) return [];
        return [...notebooks]
            .sort((a, b) => b._creationTime - a._creationTime)
            .slice(0, limit);
    };

    const getRecentTags = (limit: number = 3) => {
        if (!allTags) return [];
        // For tags, we'll just take the first few since we don't have timestamp data
        return allTags.slice(0, limit);
    };

    const getRecentNotes = (limit: number = 3) => {
        if (!notes) return [];
        return [...notes]
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, limit);
    };

    // Handle search input changes - shows dropdown with recommendations
    const handleSearchInputChange = (value: string) => {
        setSearchInput(value);
        setIsSearching(false);
        if (!value.trim()) {
            setSearchQuery('');
            setShowDropdown(false);
        } else {
            setShowDropdown(true);
        }
    };

    // Handle Enter key - performs full search
    const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            setSearchQuery(searchInput);
            setIsSearching(true);
            setShowDropdown(false);
        } else if (e.key === 'Escape') {
            setSearchInput('');
            setSearchQuery('');
            setIsSearching(false);
            setShowDropdown(false);
            searchInputRef.current?.blur();
        }
    };

    // Get recommendations based on search input
    const getRecommendations = () => {
        if (!searchInput.trim()) {
            return {
                notebooks: getRecentNotebooks(3),
                tags: getRecentTags(3),
                notes: getRecentNotes(3)
            };
        }
        
        const query = searchInput.toLowerCase();
        return {
            notebooks: notebooks?.filter(nb => 
                nb.name.toLowerCase().includes(query)
            ).slice(0, 3) || [],
            tags: allTags?.filter(tag => 
                tag.toLowerCase().includes(query)
            ).slice(0, 3) || [],
            notes: notes?.filter(note => 
                note.title.toLowerCase().includes(query) ||
                note.content.toLowerCase().includes(query)
            ).slice(0, 3) || []
        };
    };

    const recommendations = getRecommendations();
    const hasRecommendations = recommendations.notebooks.length > 0 || 
                               recommendations.tags.length > 0 || 
                               recommendations.notes.length > 0;

    // Filtered results (only when Enter is pressed)
    const filteredNotebooks = useMemo(() => {
        if (!isSearching || !searchQuery.trim()) return [];
        if (!notebooks) return [];
        
        const query = searchQuery.toLowerCase();
        return notebooks.filter(nb => 
            nb.name.toLowerCase().includes(query)
        );
    }, [notebooks, searchQuery, isSearching]);

    const filteredTags = useMemo(() => {
        if (!isSearching || !searchQuery.trim()) return [];
        if (!allTags) return [];
        
        const query = searchQuery.toLowerCase();
        return allTags.filter(tag => 
            tag.toLowerCase().includes(query)
        );
    }, [allTags, searchQuery, isSearching]);

    const filteredNotes = useMemo(() => {
        if (!isSearching || !searchQuery.trim()) return [];
        if (!notes) return [];
        
        const query = searchQuery.toLowerCase();
        return notes.filter(note => 
            note.title.toLowerCase().includes(query) ||
            note.content.toLowerCase().includes(query)
        );
    }, [notes, searchQuery, isSearching]);



    const getNotebookNoteCount = (notebookId: Id<'notebooks'>) => {
        return notes?.filter(note => note.notebookId === notebookId).length || 0;
    };

    const getNotebookNotes = (notebookId: Id<'notebooks'>) => {
        if (!notes) return [];
        return notes
            .filter(note => note.notebookId === notebookId)
            .sort((a, b) => b.updatedAt - a.updatedAt);
    };

    const sortedNotebooks = useMemo(() => {
        const source = isSearching && searchQuery.trim() ? filteredNotebooks : notebooks || [];
        const sorted = [...source];
        switch (sortBy) {
            case 'name':
                return sorted.sort((a, b) => a.name.localeCompare(b.name));
            case 'date':
                return sorted.sort((a, b) => b._creationTime - a._creationTime);
            case 'notes':
                return sorted.sort((a, b) => 
                    getNotebookNoteCount(b._id) - getNotebookNoteCount(a._id)
                );
            default:
                return sorted;
        }
    }, [filteredNotebooks, notebooks, sortBy, notes, isSearching, searchQuery]);

    const displayTags = isSearching && searchQuery.trim() ? filteredTags : (allTags || []);
    const displayNotes = isSearching && searchQuery.trim() ? filteredNotes : (notes || []);

    const recentNotes = getRecentNotes(3);
    const totalNotes = notes?.length || 0;
    const totalNotebooks = notebooks?.length || 0;
    const totalTags = allTags?.length || 0;

    // Check if we should show any sections
    const hasSearchResults = isSearching && (filteredNotebooks.length > 0 || filteredTags.length > 0 || filteredNotes.length > 0);

    return (
        <div className="h-full flex flex-col animate-fade-in">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-border/50">
                <div>
                    <h1 className="text-xl font-semibold text-foreground">Notes Explorer</h1>
                    <p className="text-sm text-muted mt-0.5">
                        {totalNotes} note{totalNotes !== 1 ? 's' : ''} · {totalNotebooks} notebook{totalNotebooks !== 1 ? 's' : ''} · {totalTags} tag{totalTags !== 1 ? 's' : ''}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => setViewMode('grid')}
                        className={`p-2 rounded-lg transition-colors ${
                            viewMode === 'grid' 
                                ? 'bg-surface text-foreground' 
                                : 'text-muted hover:text-foreground hover:bg-surface/50'
                        }`}
                    >
                        <Grid3X3 className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => setViewMode('list')}
                        className={`p-2 rounded-lg transition-colors ${
                            viewMode === 'list' 
                                ? 'bg-surface text-foreground' 
                                : 'text-muted hover:text-foreground hover:bg-surface/50'
                        }`}
                    >
                        <List className="w-4 h-4" />
                    </button>
                    <div className="w-px h-6 bg-border mx-2" />
                    <button
                        onClick={onCreateNotebook}
                        className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-muted hover:text-foreground hover:bg-surface/50 rounded-lg transition-colors"
                    >
                        <Folder className="w-4 h-4" />
                        New Notebook
                    </button>
                    <button
                        onClick={onCreateNote}
                        className="flex items-center gap-2 px-3 py-2 text-sm font-medium bg-blue-500/10 text-blue-500 hover:bg-blue-500/20 rounded-lg transition-colors"
                    >
                        <Plus className="w-4 h-4" />
                        New Note
                    </button>
                </div>
            </div>

            {/* Search Bar with Dropdown */}
            <div className="px-6 py-3 border-b border-border/50 bg-surface/20 relative">
                <div className="flex items-center gap-4">
                    <div className="relative flex-1 max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                        <input
                            ref={searchInputRef}
                            type="text"
                            placeholder="Search notebooks, notes, or tags..."
                            value={searchInput}
                            onChange={(e) => handleSearchInputChange(e.target.value)}
                            onKeyDown={handleSearchKeyDown}
                            onFocus={() => searchInput.trim() && setShowDropdown(true)}
                            className="w-full pl-10 pr-4 py-2 bg-surface/50 border border-border rounded-lg text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500/50 transition-all"
                        />
                        {searchInput && (
                            <button
                                onClick={() => {
                                    setSearchInput('');
                                    setSearchQuery('');
                                    setIsSearching(false);
                                    setShowDropdown(false);
                                }}
                                className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 hover:bg-surface-hover rounded transition-colors"
                            >
                                <span className="text-xs text-muted">×</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Search Dropdown - Google Style */}
                {showDropdown && hasRecommendations && (
                    <div 
                        ref={dropdownRef}
                        className="absolute left-6 top-[calc(100%+4px)] w-full max-w-md bg-surface border border-border rounded-xl shadow-2xl z-50 overflow-hidden"
                    >
                        <div className="p-2">
                            {/* Notebooks Section */}
                            {recommendations.notebooks.length > 0 && (
                                <div className="mb-2">
                                    <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted uppercase tracking-wider">
                                        <Folder className="w-3 h-3" />
                                        Notebooks
                                    </div>
                                    {recommendations.notebooks.map((notebook) => (
                                        <button
                                            key={notebook._id}
                                            onClick={() => {
                                                onNotebookSelect(notebook._id);
                                                setShowDropdown(false);
                                                setSearchInput('');
                                            }}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-surface-hover rounded-lg transition-colors text-left group"
                                        >
                                            <div 
                                                className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                                                style={{ backgroundColor: notebook.color || '#6b7280' }}
                                            />
                                            <span className="flex-1 text-sm text-foreground truncate">{notebook.name}</span>
                                            <ArrowRight className="w-3.5 h-3.5 text-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Tags Section */}
                            {recommendations.tags.length > 0 && (
                                <div className="mb-2">
                                    <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted uppercase tracking-wider">
                                        <Hash className="w-3 h-3" />
                                        Tags
                                    </div>
                                    {recommendations.tags.map((tag) => {
                                        const tagNoteCount = notes?.filter(n => n.tags?.includes(tag)).length || 0;
                                        return (
                                            <button
                                                key={tag}
                                                onClick={() => {
                                                    onTagSelect(tag);
                                                    setShowDropdown(false);
                                                    setSearchInput('');
                                                }}
                                                className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-surface-hover rounded-lg transition-colors text-left group"
                                            >
                                                <Tag className="w-3.5 h-3.5 text-purple-500" />
                                                <span className="flex-1 text-sm text-foreground">{tag}</span>
                                                <span className="text-xs text-muted">{tagNoteCount} notes</span>
                                                <ArrowRight className="w-3.5 h-3.5 text-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Notes Section */}
                            {recommendations.notes.length > 0 && (
                                <div>
                                    <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted uppercase tracking-wider">
                                        <FileText className="w-3 h-3" />
                                        Notes
                                    </div>
                                    {recommendations.notes.map((note) => (
                                        <button
                                            key={note._id}
                                            onClick={() => {
                                                onNoteSelect(note._id);
                                                setShowDropdown(false);
                                                setSearchInput('');
                                            }}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-surface-hover rounded-lg transition-colors text-left group"
                                        >
                                            <FileText className="w-3.5 h-3.5 text-blue-500" />
                                            <div className="flex-1 min-w-0">
                                                <span className="text-sm text-foreground truncate block">{note.title || 'Untitled'}</span>
                                                <span className="text-xs text-muted truncate block">
                                                    {note.content?.replace(/<[^>]*>/g, '').substring(0, 50) || 'No content'}
                                                </span>
                                            </div>
                                            <ArrowRight className="w-3.5 h-3.5 text-muted opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        
                        {/* Footer with search hint */}
                        <div className="px-4 py-2 bg-surface/50 border-t border-border/50 text-xs text-muted flex items-center justify-between">
                            <span>Press Enter to see all results</span>
                            <span>ESC to close</span>
                        </div>
                    </div>
                )}

                <div className="flex items-center gap-2">
                    <span className="text-xs text-muted uppercase tracking-wider">Sort by</span>
                    <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as SortOption)}
                        className="px-3 py-2 bg-surface/50 border border-border rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                    >
                        <option value="date">Date Created</option>
                        <option value="name">Name</option>
                        <option value="notes">Note Count</option>
                    </select>
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-6">
                {/* Search Results */}
                {hasSearchResults && (
                    <div className="mb-8 animate-fade-in">
                        <div className="flex items-center gap-2 mb-4">
                            <Search className="w-4 h-4 text-blue-500" />
                            <h2 className="text-sm font-medium text-foreground">Search Results</h2>
                        </div>
                        
                        {/* Search: Notebooks */}
                        {filteredNotebooks.length > 0 && (
                            <div className="mb-6">
                                <h3 className="text-xs text-muted uppercase tracking-wider mb-3">
                                    Notebooks ({filteredNotebooks.length})
                                </h3>
                                <div className={viewMode === 'grid' ? 'grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3' : 'space-y-1'}>
                                    {filteredNotebooks.map((notebook) => (
                                        <NotebookItem
                                            key={notebook._id}
                                            notebook={notebook}
                                            noteCount={getNotebookNoteCount(notebook._id)}
                                            notes={getNotebookNotes(notebook._id)}
                                            viewMode={viewMode}
                                            isExpanded={expandedNotebooks.has(notebook._id)}
onToggleExpand={() => toggleNotebookExpand(notebook._id)}
                                            onSelect={() => onNotebookSelect(notebook._id)}
                                            onNoteClick={onNoteSelect}
                                            onMenuOpen={(e) => onNotebookMenuOpen(notebook._id, e)}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Search: Tags */}
                        {filteredTags.length > 0 && (
                            <div className="mb-6">
                                <h3 className="text-xs text-muted uppercase tracking-wider mb-3">
                                    Tags ({filteredTags.length})
                                </h3>
                                <div className="flex flex-wrap gap-2">
                                    {filteredTags.map((tag) => {
                                        const tagNoteCount = notes?.filter(n => n.tags?.includes(tag)).length || 0;
                                        return (
                                            <button
                                                key={tag}
                                                onClick={() => onTagSelect(tag)}
                                                className="group flex items-center gap-2 px-3 py-2 bg-surface/50 hover:bg-surface border border-border hover:border-purple-500/30 rounded-lg transition-all"
                                            >
                                                <Tag className="w-3.5 h-3.5 text-purple-500" />
                                                <span className="text-sm text-foreground">{tag}</span>
                                                <span className="text-xs text-muted group-hover:text-purple-500 transition-colors">
                                                    {tagNoteCount}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Search: Notes */}
                        {filteredNotes.length > 0 && (
                            <div>
                                <h3 className="text-xs text-muted uppercase tracking-wider mb-3">
                                    Notes ({filteredNotes.length})
                                </h3>
                                <div className={viewMode === 'grid' ? 'grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3' : 'space-y-2'}>
                                    {filteredNotes.map((note) => (
                                        <NoteCard 
                                            key={note._id} 
                                            note={note} 
                                            viewMode={viewMode}
                                            onClick={() => onNoteSelect(note._id)}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* No Results */}
                        {filteredNotebooks.length === 0 && filteredTags.length === 0 && filteredNotes.length === 0 && (
                            <div className="text-center py-12">
                                <p className="text-sm text-muted">No results found for "{searchQuery}"</p>
                            </div>
                        )}
                    </div>
                )}

                {/* Normal View - Recent Notes */}
                {!searchInput && recentNotes.length > 0 && (
                    <div className="mb-8">
                        <div className="flex items-center gap-2 mb-4">
                            <Clock className="w-4 h-4 text-muted" />
                            <h2 className="text-sm font-medium text-foreground">Recent Notes</h2>
                        </div>
                        <div className={viewMode === 'grid' ? 'grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3' : 'space-y-2'}>
                            {recentNotes.map((note) => (
                                <NoteCard 
                                    key={note._id} 
                                    note={note} 
                                    viewMode={viewMode}
                                    onClick={() => onNoteSelect(note._id)}
                                />
                            ))}
                        </div>
                    </div>
                )}

                {/* Normal View - Notebooks */}
                {!searchInput && (
                    <div className="mb-8">
                        <div className="flex items-center gap-2 mb-4">
                            <Folder className="w-4 h-4 text-muted" />
                            <h2 className="text-sm font-medium text-foreground">Notebooks</h2>
                            <span className="text-xs text-muted">({sortedNotebooks.length})</span>
                        </div>
                        
                        {sortedNotebooks.length === 0 ? (
                            <div className="text-center py-12 bg-surface/20 rounded-xl border border-dashed border-border">
                                <Folder className="w-10 h-10 text-muted/30 mx-auto mb-3" />
                                <p className="text-sm text-muted">No notebooks yet</p>
                                <button
                                    onClick={onCreateNotebook}
                                    className="mt-3 text-sm text-blue-500 hover:text-blue-400 transition-colors"
                                >
                                    Create your first notebook
                                </button>
                            </div>
                        ) : (
                            <div className={viewMode === 'grid' ? 'grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3' : 'space-y-1'}>
                                {sortedNotebooks.map((notebook) => (
                                    <NotebookItem
                                        key={notebook._id}
                                        notebook={notebook}
                                        noteCount={getNotebookNoteCount(notebook._id)}
                                        notes={getNotebookNotes(notebook._id)}
                                        viewMode={viewMode}
                                        isExpanded={expandedNotebooks.has(notebook._id)}
                                        onToggleExpand={() => toggleNotebookExpand(notebook._id)}
                                        onSelect={() => onNotebookSelect(notebook._id)}
                                        onNoteClick={onNoteSelect}
                                        onMenuOpen={(e) => onNotebookMenuOpen(notebook._id, e)}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* Normal View - Tags */}
                {!searchInput && displayTags.length > 0 && (
                    <div>
                        <div className="flex items-center gap-2 mb-4">
                            <Hash className="w-4 h-4 text-muted" />
                            <h2 className="text-sm font-medium text-foreground">Tags</h2>
                            <span className="text-xs text-muted">({displayTags.length})</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {displayTags.map((tag) => {
                                const tagNoteCount = notes?.filter(n => n.tags?.includes(tag)).length || 0;
                                return (
                                    <button
                                        key={tag}
                                        onClick={() => onTagSelect(tag)}
                                        className="group flex items-center gap-2 px-3 py-2 bg-surface/50 hover:bg-surface border border-border hover:border-purple-500/30 rounded-lg transition-all"
                                    >
                                        <Tag className="w-3.5 h-3.5 text-purple-500" />
                                        <span className="text-sm text-foreground">{tag}</span>
                                        <span className="text-xs text-muted group-hover:text-purple-500 transition-colors">
                                            {tagNoteCount}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

interface NotebookItemProps {
    notebook: Notebook;
    noteCount: number;
    notes: Note[];
    viewMode: ViewMode;
    isExpanded: boolean;
    onToggleExpand: (e?: React.MouseEvent) => void;
    onSelect: () => void;
    onNoteClick: (id: Id<'notes'>) => void;
    onMenuOpen: (e: React.MouseEvent) => void;
}

function NotebookItem({ 
    notebook, 
    noteCount, 
    notes, 
    viewMode, 
    isExpanded,
    onToggleExpand,
    onSelect, 
    onNoteClick,
    onMenuOpen
}: NotebookItemProps) {
    if (viewMode === 'list') {
        return (
            <div className="space-y-1">
                <div 
                    className="group flex items-center gap-3 px-3 py-2.5 bg-surface/30 hover:bg-surface border border-border/50 hover:border-border rounded-lg cursor-pointer transition-all"
                    onClick={onToggleExpand}
                >
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleExpand();
                        }}
                        className="p-0.5 hover:bg-surface-hover rounded transition-colors"
                    >
                        {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-muted" />
                        ) : (
                            <ChevronRight className="w-4 h-4 text-muted" />
                        )}
                    </button>
                    
                    <div 
                        className="w-3 h-3 rounded-full flex-shrink-0"
                        style={{ backgroundColor: notebook.color || '#6b7280' }}
                    />
                    
                    <div className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-foreground truncate">
                            {notebook.name}
                        </span>
                    </div>
                    
                    <span className="text-xs text-muted">
                        {noteCount} note{noteCount !== 1 ? 's' : ''}
                    </span>
                    
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            onMenuOpen(e);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-surface-hover rounded-lg transition-all"
                    >
                        <MoreVertical className="w-3.5 h-3.5 text-muted" />
                    </button>
                </div>
                
                {/* Expanded Notes */}
                {isExpanded && notes.length > 0 && (
                    <div className="ml-6 space-y-1">
                        {notes.slice(0, 5).map((note) => (
                            <div
                                key={note._id}
                                onClick={() => onNoteClick(note._id)}
                                className="flex items-center gap-3 px-3 py-2 text-muted hover:text-foreground hover:bg-surface/50 rounded-lg cursor-pointer transition-colors"
                            >
                                <FileText className="w-3.5 h-3.5" />
                                <span className="text-sm truncate flex-1">{note.title || 'Untitled'}</span>
                                <span className="text-xs text-muted/60">
                                    {new Date(note.updatedAt).toLocaleDateString()}
                                </span>
                            </div>
                        ))}
                        {notes.length > 5 && (
                            <div className="px-3 py-1.5 text-xs text-muted">
                                +{notes.length - 5} more
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    }

    // Grid View
    return (
        <div className="group bg-surface/30 hover:bg-surface border border-border/50 hover:border-border rounded-xl overflow-hidden transition-all hover:shadow-lg">
            <div 
                className="p-4 cursor-pointer"
                onClick={onToggleExpand}
            >
                <div className="flex items-start justify-between mb-3">
                    <div 
                        className="w-10 h-10 rounded-xl flex items-center justify-center"
                        style={{ backgroundColor: `${notebook.color || '#6b7280'}20` }}
                    >
                        <FolderOpen 
                            className="w-5 h-5"
                            style={{ color: notebook.color || '#6b7280' }}
                        />
                    </div>
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            onMenuOpen(e);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-surface-hover rounded-lg transition-all"
                    >
                        <MoreVertical className="w-3.5 h-3.5 text-muted" />
                    </button>
                </div>
                
                <h3 className="font-medium text-foreground truncate mb-1">
                    {notebook.name}
                </h3>
                <p className="text-xs text-muted">
                    {noteCount} note{noteCount !== 1 ? 's' : ''}
                </p>
            </div>
            
            {/* Preview of recent notes */}
            {isExpanded && notes.length > 0 && (
                <div className="px-4 pb-3">
                    <div className="border-t border-border/50 pt-3 space-y-1.5">
                        {notes.slice(0, 3).map((note) => (
                            <div
                                key={note._id}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onNoteClick(note._id);
                                }}
                                className="flex items-center gap-2 text-xs text-muted hover:text-foreground cursor-pointer transition-colors"
                            >
                                <FileText className="w-3 h-3 flex-shrink-0" />
                                <span className="truncate">{note.title || 'Untitled'}</span>
                            </div>
                        ))}
                        {notes.length > 3 && (
                            <p className="text-xs text-muted/60 pl-5">
                                +{notes.length - 3} more
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

interface NoteCardProps {
    note: Note;
    viewMode: ViewMode;
    onClick: () => void;
}

function NoteCard({ note, viewMode, onClick }: NoteCardProps) {
    const contentPreview = note.content?.replace(/<[^>]*>/g, '').substring(0, 100) || 'No content';
    
    if (viewMode === 'list') {
        return (
            <div
                onClick={onClick}
                className="flex items-center gap-3 px-3 py-2.5 bg-surface/30 hover:bg-surface border border-border/50 hover:border-border rounded-lg cursor-pointer transition-all group"
            >
                <FileText className="w-4 h-4 text-muted group-hover:text-blue-500 transition-colors" />
                <div className="flex-1 min-w-0">
                    <h4 className="text-sm font-medium text-foreground truncate">
                        {note.title || 'Untitled'}
                    </h4>
                    <p className="text-xs text-muted truncate">{contentPreview}</p>
                </div>
                {note.tags && note.tags.length > 0 && (
                    <div className="flex items-center gap-1">
                        <Tag className="w-3 h-3 text-purple-500" />
                        <span className="text-xs text-muted">{note.tags.length}</span>
                    </div>
                )}
                <span className="text-xs text-muted">
                    {new Date(note.updatedAt).toLocaleDateString()}
                </span>
            </div>
        );
    }

    // Grid View
    return (
        <div
            onClick={onClick}
            className="group bg-surface/30 hover:bg-surface border border-border/50 hover:border-border rounded-xl p-4 cursor-pointer transition-all hover:shadow-lg hover:-translate-y-0.5"
        >
            <div className="flex items-start justify-between mb-3">
                <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center group-hover:bg-blue-500/20 transition-colors">
                    <FileText className="w-4 h-4 text-blue-500" />
                </div>
                <span className="text-xs text-muted">
                    {new Date(note.updatedAt).toLocaleDateString()}
                </span>
            </div>
            
            <h4 className="font-medium text-foreground truncate mb-1">
                {note.title || 'Untitled'}
            </h4>
            <p className="text-xs text-muted line-clamp-2 mb-3">
                {contentPreview}
            </p>
            
            {note.tags && note.tags.length > 0 && (
                <div className="flex items-center gap-1 flex-wrap">
                    {note.tags.slice(0, 2).map((tag) => (
                        <span 
                            key={tag}
                            className="text-[10px] px-1.5 py-0.5 bg-purple-500/10 text-purple-500 rounded"
                        >
                            {tag}
                        </span>
                    ))}
                    {note.tags.length > 2 && (
                        <span className="text-[10px] text-muted">+{note.tags.length - 2}</span>
                    )}
                </div>
            )}
        </div>
    );
}
