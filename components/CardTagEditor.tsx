import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { normalizeTagsForStorage } from '@/src/domain/cardTags';

export function CardTagEditor({
  tags,
  onChange,
}: {
  tags: string[];
  onChange: (next: string[]) => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const tint = Colors[scheme].tint;
  const [draft, setDraft] = useState('');

  const inputStyle = [
    styles.input,
    scheme === 'dark'
      ? { backgroundColor: 'rgba(0,0,0,0.35)', color: '#fff', borderColor: 'rgba(255,255,255,0.18)' }
      : { backgroundColor: 'rgba(255,255,255,0.92)', color: '#111', borderColor: 'rgba(0,0,0,0.12)' },
  ];

  const commitDraft = useCallback(() => {
    const chunk = draft.trim();
    if (!chunk) return;
    const merged = normalizeTagsForStorage([...tags, ...chunk.split(',').map((x) => x.trim()).filter(Boolean)]);
    onChange(merged);
    setDraft('');
  }, [draft, tags, onChange]);

  const remove = useCallback(
    (tag: string) => {
      onChange(tags.filter((t) => t !== tag));
    },
    [tags, onChange],
  );

  return (
    <RNView style={styles.wrap}>
      <Text style={styles.label}>Tags</Text>
      <Text style={styles.hint}>
        Reuse a tag (like a word or theme) across cards to gather every saved pronunciation clip under Vocab.
      </Text>
      {tags.length > 0 ? (
        <RNView style={styles.chipRow}>
          {tags.map((t) => (
            <RNView key={t} style={[styles.chip, scheme === 'dark' ? styles.chipDark : styles.chipLight]}>
              <Text style={styles.chipText}>{t}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove tag ${t}`}
                hitSlop={8}
                onPress={() => remove(t)}
                style={styles.chipRemove}>
                <Text style={[styles.chipRemoveText, { color: tint }]}>×</Text>
              </Pressable>
            </RNView>
          ))}
        </RNView>
      ) : null}
      <RNView style={styles.addRow}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Add tag (comma-separated ok)"
          placeholderTextColor="rgba(127,127,127,0.85)"
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={() => commitDraft()}
          returnKeyType="done"
          style={inputStyle as any}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add tag"
          onPress={() => commitDraft()}
          disabled={!draft.trim()}
          style={({ pressed }) => [
            styles.addBtn,
            { backgroundColor: tint, opacity: !draft.trim() ? 0.45 : pressed ? 0.88 : 1 },
          ]}>
          <Text style={styles.addBtnText}>Add</Text>
        </Pressable>
      </RNView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  label: { fontSize: 14, fontWeight: '800' },
  hint: { opacity: 0.68, fontSize: 12, lineHeight: 17 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 999,
    gap: 4,
  },
  chipLight: { backgroundColor: 'rgba(127,127,127,0.14)' },
  chipDark: { backgroundColor: 'rgba(255,255,255,0.10)' },
  chipText: { fontSize: 13, fontWeight: '700' },
  chipRemove: { paddingHorizontal: 6, paddingVertical: 2 },
  chipRemoveText: { fontSize: 18, fontWeight: '700', lineHeight: 20 },
  addRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  addBtn: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 12 },
  addBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
