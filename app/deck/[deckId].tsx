import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View as RNView } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { CardTagEditor } from '@/components/CardTagEditor';
import {
  applyDraftToCard,
  buildQuestionOptsFromDraft,
  emptyMcqCardDraft,
  McqCardForm,
  mcqDraftFromCard,
  validateDraftForSave,
} from '@/components/McqCardForm';
import { Text, View } from '@/components/Themed';
import { CompactAudioPlayer, CompactVideoPlayer } from '@/components/CompactMedia';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { normalizeTagsForStorage } from '@/src/domain/cardTags';
import { cardQuestionType, isWordBankCard, questionTypeLabel, wordBankInstruction } from '@/src/domain/cardQuestion';
import type { Card } from '@/src/domain/types';
import { groupCardsByLesson, groupDeckByUnitWithLevels, lessonLabelFromTags, resolveDeckGroupCards } from '@/src/domain/wordTags';
import { WordBankChips } from '@/components/WordBankChips';
import { resolveLibraryVideo } from '@/src/media/resolveCardMedia';
import { useAppState } from '@/src/state/AppState';

function PrimaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const scheme = useColorScheme() ?? 'light';
  const bg = Colors[scheme].tint;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}>
      <Text style={styles.btnText} lightColor="#fff" darkColor="#fff">
        {label}
      </Text>
    </Pressable>
  );
}

type CardViewMode = 'all' | 'unit';

function ViewModeToggle({
  mode,
  onChange,
  scheme,
  hidden,
}: {
  mode: CardViewMode;
  onChange: (mode: CardViewMode) => void;
  scheme: 'light' | 'dark';
  hidden?: boolean;
}) {
  if (hidden) return null;
  const activeBg = Colors[scheme].tint;
  const renderBtn = (value: CardViewMode, label: string) => {
    const active = mode === value;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => onChange(value)}
        style={[
          styles.viewToggleBtn,
          active ? { backgroundColor: activeBg } : { backgroundColor: 'rgba(127,127,127,0.14)' },
        ]}>
        <Text style={[styles.viewToggleText, active ? { color: '#fff' } : null]}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <RNView style={styles.viewToggleRow}>
      {renderBtn('all', 'All')}
      {renderBtn('unit', 'By unit')}
    </RNView>
  );
}

export default function DeckDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ deckId: string; groupKey?: string }>();
  const deckId = params.deckId ?? '';
  const groupKey = typeof params.groupKey === 'string' ? params.groupKey : undefined;
  const { state, addCard, getCardsByDeck, updateCard, deleteCard } = useAppState();
  const scheme = useColorScheme() ?? 'light';

  const deck = state.data.decks.find((d) => d.id === deckId);
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<CardViewMode>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState(emptyMcqCardDraft());
  const [editTags, setEditTags] = useState<string[]>([]);

  const cardsAll = useMemo(() => getCardsByDeck(deckId), [getCardsByDeck, deckId, state.data.cards]);
  const groupScope = useMemo(
    () => resolveDeckGroupCards(cardsAll, groupKey),
    [cardsAll, groupKey],
  );
  const scopedCards = groupScope.cards;
  const activeGroupLabel = groupScope.label;
  const cards = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return scopedCards;
    return scopedCards.filter((c) => {
      const hay = `${c.front}\n${c.back}\n${c.notes ?? ''}\n${(c.tags ?? []).join('\n')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [scopedCards, query]);
  const unitBreakdown = useMemo(
    () => (viewMode === 'unit' && !groupKey ? groupDeckByUnitWithLevels(cards) : []),
    [cards, viewMode, groupKey],
  );
  const levelGroups = useMemo(() => (groupKey ? groupCardsByLesson(scopedCards) : []), [scopedCards, groupKey]);
  const due = useMemo(() => {
    const now = Date.now();
    return scopedCards.filter((c) => !c.suspended && c.srs.dueAt <= now).length;
  }, [scopedCards]);

  const [addDraft, setAddDraft] = useState(emptyMcqCardDraft());

  const createCard = () => {
    const err = validateDraftForSave(addDraft);
    if (err) return;
    addCard(
      deckId,
      addDraft.front,
      addDraft.back,
      addDraft.notes || undefined,
      undefined,
      undefined,
      buildQuestionOptsFromDraft(addDraft),
    );
    setAddDraft(emptyMcqCardDraft(addDraft.questionType));
  };

  const beginEdit = (cardId: string) => {
    const c = cardsAll.find((x) => x.id === cardId);
    if (!c) return;
    setEditingId(cardId);
    setEditDraft(mcqDraftFromCard(c));
    setEditTags(c.tags ? [...c.tags] : []);
  };

  const saveEdit = () => {
    if (!editingId) return;
    const c = cardsAll.find((x) => x.id === editingId);
    if (!c) return;
    const err = validateDraftForSave(editDraft);
    if (err) return;
    updateCard({
      ...applyDraftToCard(c, editDraft),
      tags: editTags.length ? normalizeTagsForStorage(editTags) : undefined,
    });
    setEditingId(null);
  };

  const inputStyle = useMemo(
    () => [
      styles.input,
      scheme === 'dark'
        ? { backgroundColor: 'rgba(0,0,0,0.35)', color: '#fff', borderColor: 'rgba(255,255,255,0.18)' }
        : { backgroundColor: 'rgba(255,255,255,0.9)', color: '#111', borderColor: 'rgba(0,0,0,0.12)' },
    ],
    [scheme]
  );

  const renderCardRow = (item: Card) => {
    const resolvedVid = resolveLibraryVideo(item, state.data.sourceVideos);
    const lessonLabel = lessonLabelFromTags(item.tags);
    return (
      <RNView key={item.id} style={styles.row}>
        <RNView style={styles.rowInner}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Practice card: ${item.front.slice(0, 80)}`}
            style={({ pressed }) => [{ flex: 1, opacity: pressed ? 0.85 : 1 }]}
            onPress={() =>
              router.push({ pathname: '/practice/[cardId]', params: { cardId: item.id } })
            }>
            <Text style={styles.rowTitle}>{item.front}</Text>
            {isWordBankCard(item) ? (
              <>
                <Text style={styles.muted}>{wordBankInstruction(item.notes)}</Text>
                <WordBankChips words={item.wordBank ?? []} />
                <Text style={[styles.muted, { fontSize: 12 }]}>Answer hidden until practice</Text>
              </>
            ) : (
              <Text style={styles.muted}>{item.back}</Text>
            )}
            <Text style={[styles.muted, { fontSize: 12 }]}>
              {questionTypeLabel(cardQuestionType(item))}
              {viewMode === 'all' && lessonLabel ? ` · ${lessonLabel}` : ''}
            </Text>
            {item.tags?.length ? (
              <Text style={[styles.muted, { fontSize: 12 }]}>Tags: {item.tags.join(' · ')}</Text>
            ) : null}
            {item.notes && !isWordBankCard(item) ? (
              <Text style={styles.muted}>{item.notes}</Text>
            ) : null}
            {item.audio?.dataUrl ? <CompactAudioPlayer src={item.audio.dataUrl} /> : null}
            {resolvedVid ? (
              <CompactVideoPlayer src={resolvedVid.src} clipRange={resolvedVid.clipRange} />
            ) : null}
            <Text style={[styles.muted, { marginTop: 8, fontSize: 12 }]}>Tap to practice</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Practice this card"
            onPress={() =>
              router.push({ pathname: '/practice/[cardId]', params: { cardId: item.id } })
            }
            style={styles.pill}>
            <Text style={styles.pillText}>
              {item.suspended
                ? 'susp'
                : item.srs.dueAt <= Date.now()
                  ? 'due'
                  : new Date(item.srs.dueAt).toLocaleDateString()}
            </Text>
          </Pressable>
        </RNView>

        <RNView style={{ marginTop: 10, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Pressable onPress={() => beginEdit(item.id)} style={styles.smallBtn}>
            <Text style={styles.smallBtnText}>Edit</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              const now = Date.now();
              updateCard({ ...item, suspended: !item.suspended, updatedAt: now });
            }}
            style={styles.smallBtn}>
            <Text style={styles.smallBtnText}>{item.suspended ? 'Unsuspend' : 'Suspend'}</Text>
          </Pressable>
          <Pressable onPress={() => deleteCard(item.id)} style={[styles.smallBtn, styles.dangerBtn]}>
            <Text style={[styles.smallBtnText, styles.dangerText]}>Delete</Text>
          </Pressable>
        </RNView>
      </RNView>
    );
  };

  return (
    <View style={styles.outer}>
      <Stack.Screen options={{ title: activeGroupLabel ? `${deck?.name ?? 'Deck'} · ${activeGroupLabel}` : deck?.name ?? 'Deck' }} />

      {!deck ? (
        <Text style={[styles.muted, styles.fallbackPad]}>Deck not found.</Text>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          <RNView style={styles.card}>
            <RNView style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.sectionTitle}>Overview</Text>
              <RNView style={styles.pill}>
                <Text style={styles.pillText}>{due} due</Text>
              </RNView>
            </RNView>
            <Text style={styles.muted}>
              {scopedCards.length} cards • {due} due • {scopedCards.filter((c) => c.suspended).length} suspended
              {activeGroupLabel ? ` · ${activeGroupLabel}` : ''}
            </Text>
            <RNView style={{ flexDirection: 'row', gap: 10 }}>
              <RNView style={{ flex: 1 }}>
                <PrimaryButton
                  label="Review this deck"
                  onPress={() => router.push({ pathname: '/review/[deckId]', params: { deckId } })}
                  disabled={due === 0}
                />
              </RNView>
              <RNView style={{ flex: 1 }}>
                <PrimaryButton label="Review all decks" onPress={() => router.push('/review')} />
              </RNView>
            </RNView>
          </RNView>

          <RNView style={styles.card}>
            <Text style={styles.sectionTitle}>Add a card</Text>
            <McqCardForm draft={addDraft} onChange={setAddDraft} inputStyle={inputStyle as any} />
            <PrimaryButton
              label="Add card"
              onPress={createCard}
              disabled={!!validateDraftForSave(addDraft)}
            />
          </RNView>

          <Text style={styles.sectionTitle}>Cards ({cards.length})</Text>
          <Text style={[styles.muted, { fontSize: 13 }]}>Tap a card to practice it.</Text>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search cards…"
            autoCapitalize="none"
            style={inputStyle as any}
          />
          <ViewModeToggle mode={viewMode} onChange={setViewMode} scheme={scheme} hidden={!!groupKey} />

          {groupKey && levelGroups.length > 1
            ? levelGroups.map((group) => (
                <RNView key={group.key} style={styles.lessonSection}>
                  <Text style={styles.lessonHeader}>
                    {group.label} ({group.cards.length})
                  </Text>
                  {group.cards.map((item) => renderCardRow(item))}
                </RNView>
              ))
            : viewMode === 'all'
              ? cards.map((item) => renderCardRow(item))
              : unitBreakdown.map((unit) => {
                  const showNestedLevels = unit.isUnitRollup && unit.levels.length > 1;
                  if (!showNestedLevels) {
                    const level = unit.levels[0];
                    if (!level) return null;
                    return (
                      <RNView key={unit.key} style={styles.lessonSection}>
                        <Text style={styles.lessonHeader}>
                          {level.label} ({level.cards.length})
                        </Text>
                        {unit.label !== level.label || level.subtitle ? (
                          <Text style={styles.lessonSubheader}>
                            {[unit.label, level.subtitle].filter(Boolean).join(' · ')}
                          </Text>
                        ) : null}
                        {level.cards.map((item) => renderCardRow(item))}
                      </RNView>
                    );
                  }
                  return (
                    <RNView key={unit.key} style={styles.lessonSection}>
                      <Text style={styles.unitSectionHeader}>
                        {unit.label} ({unit.cardCount} cards · {unit.levels.length} levels)
                      </Text>
                      {unit.levels.map((level) => (
                        <RNView key={level.key} style={styles.levelSection}>
                          <Text style={styles.levelSectionHeader}>
                            {level.label} ({level.cards.length})
                          </Text>
                          {level.subtitle ? (
                            <Text style={styles.levelSectionSubheader}>{level.subtitle}</Text>
                          ) : null}
                          {level.cards.map((item) => renderCardRow(item))}
                        </RNView>
                      ))}
                    </RNView>
                  );
                })}

          {editingId ? (
            <RNView style={styles.card}>
              <Text style={styles.sectionTitle}>Edit card</Text>
              <McqCardForm draft={editDraft} onChange={setEditDraft} inputStyle={inputStyle as any} />
              <CardTagEditor tags={editTags} onChange={setEditTags} />
              <RNView style={{ flexDirection: 'row', gap: 10 }}>
                <RNView style={{ flex: 1 }}>
                  <PrimaryButton
                    label="Save"
                    onPress={saveEdit}
                    disabled={!!validateDraftForSave(editDraft)}
                  />
                </RNView>
                <RNView style={{ flex: 1 }}>
                  <PrimaryButton label="Cancel" onPress={() => setEditingId(null)} />
                </RNView>
              </RNView>
            </RNView>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 32, gap: 12 },
  fallbackPad: { padding: 16 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  muted: { opacity: 0.7 },
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  btn: { borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnText: { fontWeight: '700' },
  row: {
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(127,127,127,0.08)',
    marginBottom: 10,
    gap: 0,
  },
  rowInner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  rowTitle: { fontSize: 15, fontWeight: '700' },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(127,127,127,0.18)',
  },
  pillText: { fontWeight: '700' },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(127,127,127,0.14)',
  },
  smallBtnText: { fontWeight: '800' },
  dangerBtn: { backgroundColor: 'rgba(214,69,69,0.12)' },
  dangerText: { color: '#d64545' },
  viewToggleRow: { flexDirection: 'row', gap: 8 },
  viewToggleBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  viewToggleText: { fontWeight: '700', fontSize: 14 },
  lessonSection: { gap: 8, marginTop: 4 },
  lessonHeader: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 8,
    marginBottom: 2,
    opacity: 0.85,
  },
  lessonSubheader: {
    fontSize: 12,
    marginBottom: 4,
    opacity: 0.7,
  },
  unitSectionHeader: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 10,
    marginBottom: 4,
    opacity: 0.9,
  },
  levelSection: { gap: 8, marginLeft: 8, marginBottom: 4 },
  levelSectionHeader: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 2,
    opacity: 0.8,
  },
  levelSectionSubheader: {
    fontSize: 12,
    marginBottom: 4,
    opacity: 0.65,
  },
});

