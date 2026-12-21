import React, { useRef, useMemo } from 'react';
import { Search, X, Pin, ChevronLeft, ChevronRight } from 'lucide-react';
import { FilterTag, Note } from '../types';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface SearchBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeFilter: FilterTag;
  onFilterChange: (tag: FilterTag) => void;
  notes: Note[];
}

export const SearchBar: React.FC<SearchBarProps> = ({
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
  notes,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: notes.length,
      pinned: 0,
      umum: 0,
      ide: 0,
      tautan: 0,
      todo: 0,
      kode: 0,
    };
    for (const note of notes) {
      if (note.isPinned) counts.pinned += 1;
      if (note.tag in counts) counts[note.tag] += 1;
    }
    return counts;
  }, [notes]);

  // Full category navbar: Semua, Disematkan, Umum, Ide, Tautan, Todo, Kode
  const filterTabs: { id: FilterTag; label: string; icon?: React.ReactNode; dotColor?: string }[] = [
    { id: 'all', label: 'Semua' },
    { id: 'pinned', label: 'Disematkan', icon: <Pin className="w-2.5 h-2.5" /> },
    { id: 'umum', label: 'Umum', dotColor: 'bg-zinc-400' },
    { id: 'ide', label: 'Ide', dotColor: 'bg-amber-400' },
    { id: 'tautan', label: 'Tautan', dotColor: 'bg-blue-400' },
    { id: 'todo', label: 'Todo', dotColor: 'bg-emerald-400' },
    { id: 'kode', label: 'Kode', dotColor: 'bg-purple-400' },
  ];

  const scrollLeft = () => {
    if (scrollRef.current) {
      scrollRef.current.scrollBy({ left: -140, behavior: 'smooth' });
    }
  };

  const scrollRight = () => {
    if (scrollRef.current) {
      scrollRef.current.scrollBy({ left: 140, behavior: 'smooth' });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (scrollRef.current && e.deltaY !== 0) {
      scrollRef.current.scrollLeft += e.deltaY;
    }
  };

  return (
    <div className="px-3 sm:px-4 py-2.5 bg-background/95 border-b border-border">
      {/* Search Input (Kolom Pencarian) */}
      <div className="relative mb-2">
        <Search className="absolute left-3 sm:left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 sm:w-3.5 sm:h-3.5 text-muted-foreground pointer-events-none" />
        <Input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Cari dalam judul atau isi catatan..."
          className="h-10 sm:h-8 pl-9 sm:pl-8 pr-9 sm:pr-7 text-sm sm:text-xs bg-card border-border"
          id="input-search-notes"
        />
        {searchQuery && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onSearchChange('')}
            className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8 sm:h-6 sm:w-6 text-muted-foreground hover:text-foreground"
            id="btn-clear-search"
            title="Hapus pencarian"
            aria-label="Hapus pencarian"
          >
            <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
          </Button>
        )}
      </div>

      {/* Navbar Kategori: Semua, Disematkan, Umum, Ide, Tautan (Scrollable Horizontal) */}
      <div className="relative flex items-center group">
        {/* Scroll Left Arrow Button (Desktop/Tablet) */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={scrollLeft}
          title="Geser ke kiri"
          aria-label="Geser kategori ke kiri"
          className="hidden sm:inline-flex h-7 w-7 mr-1 shrink-0"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </Button>

        {/* Scrollable Category Chips Track */}
        <div
          ref={scrollRef}
          onWheel={handleWheel}
          className="flex-1 flex items-center gap-1.5 sm:gap-1 overflow-x-auto no-scrollbar snap-x snap-proximity py-1 scroll-smooth select-none -mx-0.5 px-0.5"
        >
          {filterTabs.map((tab) => {
            const count = tagCounts[tab.id] ?? 0;
            const isActive = activeFilter === tab.id;

            return (
              <Button
                key={tab.id}
                type="button"
                variant={isActive ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => onFilterChange(tab.id)}
                className={`min-h-[38px] sm:min-h-0 sm:h-7 px-3 sm:px-2.5 gap-1.5 whitespace-nowrap text-xs sm:text-[11px] shrink-0 snap-start ${
                  isActive ? 'shadow-xs' : 'bg-card/60 text-muted-foreground hover:text-foreground'
                }`}
                title={`Filter kategori ${tab.label} (${count} catatan)`}
              >
                {tab.icon}
                {tab.dotColor && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tab.dotColor}`} />}
                <span>{tab.label}</span>
                <Badge
                  variant={isActive ? 'default' : 'secondary'}
                  className="text-[10px] tabular-nums font-mono px-1.5 py-0 h-4"
                >
                  {count}
                </Badge>
              </Button>
            );
          })}
        </div>

        {/* Scroll Right Arrow Button (Desktop/Tablet) */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={scrollRight}
          title="Geser ke kanan"
          aria-label="Geser kategori ke kanan"
          className="hidden sm:inline-flex h-7 w-7 ml-1 shrink-0"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
};
