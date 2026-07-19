import React from 'react';
import { Pressable, StyleSheet, View as RNView } from 'react-native';
import { useRouter } from 'expo-router';

import { Text } from '@/components/Themed';
import type { NupepaIssue } from '@/nupepa/shared/types';

import { openNupepaUrl } from './openUrl';

type Props = {
  issues: NupepaIssue[];
  emptyLabel?: string;
};

export function NupepaIssueList({ issues, emptyLabel = 'No issues.' }: Props) {
  const router = useRouter();

  if (issues.length === 0) {
    return <Text style={styles.muted}>{emptyLabel}</Text>;
  }

  return (
    <RNView>
      {issues.map((issue) => (
        <Pressable
          key={`${issue.documentId}-${issue.year}-${issue.month}-${issue.day}`}
          style={styles.issueRow}
          onPress={() =>
            router.push({
              pathname: '/nupepa/[documentId]',
              params: {
                documentId: issue.documentId,
                title: issue.title,
                year: String(issue.year),
                month: String(issue.month).padStart(2, '0'),
                day: String(issue.day).padStart(2, '0'),
              },
            })
          }
          onLongPress={() => openNupepaUrl(issue.url)}>
          <Text style={styles.issueTitle}>{issue.title}</Text>
          <Text style={styles.issueMeta}>
            {issue.year}-{String(issue.month).padStart(2, '0')}-
            {String(issue.day).padStart(2, '0')} · {issue.documentId}
          </Text>
        </Pressable>
      ))}
    </RNView>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: 14, opacity: 0.55 },
  issueRow: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#8884',
  },
  issueTitle: { fontSize: 16, fontWeight: '600' },
  issueMeta: { fontSize: 12, opacity: 0.65, marginTop: 2 },
});
