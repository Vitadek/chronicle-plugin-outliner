import React, { useCallback, useEffect, useState } from 'react';
import { List } from 'lucide-react';
import { definePlugin, PLUGIN_API_VERSION, type PluginContext } from '@chronicle/plugin-api';
import { OutlinePane } from './components/OutlinePane';
import type { Character, PlotNode, PlotEdge } from './lib/types';
import { DEFAULT_CHARACTER_PALETTE } from './components/CharacterSheet';

/**
 * Outliner — the planning surface: synopsis, navigation, plot canvas, character
 * sheets and notes, with a pop-out window for a second monitor.
 *
 * Owns its own data. Characters, plot nodes and plot edges are stored in the
 * plugin's PER-MANUSCRIPT state, so each book keeps its own cast and graph and
 * it all syncs with the user's account — the app core knows nothing about any
 * of it.
 */

interface OutlinerState {
  characters?: Character[];
  plotNodes?: PlotNode[];
  plotEdges?: PlotEdge[];
  synopsis?: string;
}

const newId = () => Math.random().toString(36).substr(2, 9);

const OutlinerTab: React.FC<PluginContext> = (ctx) => {
  const { editor, manuscriptId, state } = ctx;

  // Mirror the persisted per-manuscript state locally so edits render instantly.
  const read = useCallback((): OutlinerState => (state.getForManuscript() as OutlinerState) || {}, [state]);
  const [data, setData] = useState<OutlinerState>(read);

  // Re-read when the open manuscript changes — each book has its own board.
  useEffect(() => {
    setData(read());
  }, [manuscriptId, read]);

  const commit = useCallback((next: OutlinerState) => {
    setData(next);
    state.setForManuscript(next as Record<string, unknown>);
  }, [state]);

  const characters = data.characters ?? [];
  const plotNodes = data.plotNodes ?? [];
  const plotEdges = data.plotEdges ?? [];

  // Structural headings for the Navigation tab, read live from the editor.
  const headings = React.useMemo(() => {
    if (!editor || editor.isDestroyed) return [];
    const out: { id: string; text: string; level: number }[] = [];
    editor.state.doc.descendants((node: any) => {
      if (node.type.name === 'heading') {
        const text = node.textContent?.trim();
        if (text) out.push({ id: `${text}-${out.length}`, text, level: node.attrs.level });
      }
    });
    return out;
  }, [editor, editor?.state.doc]);

  const handleHeadingClick = (text: string) => {
    if (!editor || editor.isDestroyed) return;
    // Scroll the matching heading into view.
    let pos: number | null = null;
    editor.state.doc.descendants((node: any, p: number) => {
      if (pos === null && node.type.name === 'heading' && node.textContent.trim() === text) pos = p;
    });
    if (pos !== null) editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
  };

  return (
    <OutlinePane
      isDarkMode={document.documentElement.classList.contains('dark')}
      editor={editor}
      synopsis={data.synopsis}
      onUpdateSynopsis={(text) => commit({ ...data, synopsis: text })}
      headings={headings}
      onHeadingClick={handleHeadingClick}
      characters={characters}
      plotNodes={plotNodes}
      plotEdges={plotEdges}
      onAddCharacter={() => {
        const color = DEFAULT_CHARACTER_PALETTE[characters.length % DEFAULT_CHARACTER_PALETTE.length];
        commit({
          ...data,
          characters: [...characters, { id: newId(), name: '', lastModified: Date.now(), color }],
        });
      }}
      onUpdateCharacter={(id, patch) =>
        commit({
          ...data,
          characters: characters.map((c) => (c.id === id ? { ...c, ...patch, lastModified: Date.now() } : c)),
        })
      }
      onDeleteCharacter={(id) =>
        commit({
          ...data,
          characters: characters.filter((c) => c.id !== id),
          // Cascade: drop the character from any event that tagged them.
          plotNodes: plotNodes.map((n) => ({
            ...n,
            characterIds: (n.characterIds ?? []).filter((cid) => cid !== id),
          })),
        })
      }
      onAddPlotNode={(kind) =>
        commit({
          ...data,
          plotNodes: [
            ...plotNodes,
            {
              id: newId(),
              type: kind,
              title: kind === 'event' ? 'New event' : 'Note',
              x: 80 + (plotNodes.length % 5) * 40,
              y: 80 + (plotNodes.length % 7) * 30,
              lastModified: Date.now(),
            },
          ],
        })
      }
      onUpdatePlotNode={(id, patch) =>
        commit({
          ...data,
          plotNodes: plotNodes.map((n) => (n.id === id ? { ...n, ...patch, lastModified: Date.now() } : n)),
        })
      }
      onDeletePlotNode={(id) =>
        commit({
          ...data,
          plotNodes: plotNodes.filter((n) => n.id !== id),
          // Cascade: an edge to a removed node is meaningless.
          plotEdges: plotEdges.filter((e) => e.from !== id && e.to !== id),
        })
      }
      onAddPlotEdge={(from, to) => {
        if (from === to) return;
        if (plotEdges.some((e) => e.from === from && e.to === to)) return;
        commit({ ...data, plotEdges: [...plotEdges, { id: newId(), from, to, lastModified: Date.now() }] });
      }}
      onDeletePlotEdge={(id) => commit({ ...data, plotEdges: plotEdges.filter((e) => e.id !== id) })}
      chapters={[]}
      currentChapterId=""
      onSelectChapter={() => {}}
    />
  );
};

export default definePlugin({
  apiVersion: PLUGIN_API_VERSION,
  id: 'chronicle.outliner',
  name: 'Outliner',
  description: 'Synopsis, navigation, plot canvas, character sheets and notes — with a pop-out window.',

  contributes: {
    sidebarTabs: [
      {
        id: 'outline',
        label: 'Outline',
        icon: List,
        render: (ctx) => <OutlinerTab {...ctx} />,
      },
    ],
  },
});
