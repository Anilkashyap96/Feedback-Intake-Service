import { Alert, Badge, Button, Container, Group, Paper, SimpleGrid, Stack, Table, Text, Textarea, Title } from '@mantine/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, listFeedback, submitFeedback } from './api';
import type { FeedbackRecord } from './types';

const MAX = 2000;

/** "feature_request" -> "feature request" (capitalised by CSS where shown). */
const pretty = (value: string) => value.replace(/_/g, ' ');

function countBy<K extends keyof FeedbackRecord>(records: FeedbackRecord[], key: K): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const r of records) counts.set(String(r[key]), (counts.get(String(r[key])) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function AggregateCard({ title, rows }: { title: string; rows: Array<[string, number]> }) {
  return (
    <Paper className="card agg-card" p="md" data-testid={`agg-${title.toLowerCase().replace(/\s+/g, '-')}`}>
      <Text className="agg-title" mb="xs">
        {title}
      </Text>
      {rows.length === 0 ? (
        <Text c="dimmed" size="sm">
          No data yet
        </Text>
      ) : (
        rows.map(([label, n]) => (
          <Group key={label} className="agg-row" justify="space-between">
            <Text size="sm" className="cap">
              {pretty(label)}
            </Text>
            <Badge variant="light">{n}</Badge>
          </Group>
        ))
      )}
    </Paper>
  );
}

export function App() {
  const [records, setRecords] = useState<FeedbackRecord[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setRecords(await listFeedback());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load feedback');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await submitFeedback(text.trim());
      setText('');
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const byCategory = useMemo(() => countBy(records, 'category'), [records]);
  const bySeverity = useMemo(() => countBy(records, 'severity'), [records]);
  const bySentiment = useMemo(() => countBy(records, 'sentiment'), [records]);
  const byStatus = useMemo(() => countBy(records, 'status'), [records]);

  const trimmed = text.trim();
  const invalid = trimmed.length === 0 || trimmed.length > MAX;

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <header className="page-header">
          <Title order={2}>Feedback Intake</Title>
          <p className="subtitle">Submit feedback and see how the AI classified it.</p>
        </header>

        <Paper className="card" p="md">
          <Stack gap="sm">
            <Textarea
              label="Submit feedback"
              placeholder="Tell us what happened..."
              autosize
              minRows={3}
              value={text}
              onChange={(e) => setText(e.currentTarget.value)}
              description={`${trimmed.length}/${MAX}`}
              error={trimmed.length > MAX ? `Max ${MAX} characters` : undefined}
            />
            {error && (
              <Alert color="red" title="Not saved">
                {error}
              </Alert>
            )}
            <Group>
              <Button onClick={onSubmit} loading={submitting} disabled={invalid}>
                Submit
              </Button>
            </Group>
          </Stack>
        </Paper>

        <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
          <AggregateCard title="By category" rows={byCategory} />
          <AggregateCard title="By severity" rows={bySeverity} />
          <AggregateCard title="By sentiment" rows={bySentiment} />
          <AggregateCard title="By status" rows={byStatus} />
        </SimpleGrid>

        {loadError && (
          <Alert color="red" title="Could not load records">
            {loadError}
          </Alert>
        )}

        <Paper className="card table-wrap">
          <Table className="records-table" striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Submitted</Table.Th>
                <Table.Th>Category</Table.Th>
                <Table.Th>Severity</Table.Th>
                <Table.Th>Sentiment</Table.Th>
                <Table.Th>Summary</Table.Th>
                <Table.Th>Suggested action</Table.Th>
                <Table.Th>Status</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {records.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={7} className="empty-row">
                    <Text c="dimmed" ta="center">
                      No feedback yet
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ) : (
                records.map((r) => (
                  <Table.Tr key={r.id}>
                    <Table.Td className="col-date">{new Date(r.submittedAt).toLocaleString()}</Table.Td>
                    <Table.Td className="cap">{pretty(r.category)}</Table.Td>
                    <Table.Td className="col-sev">
                      <Badge className="sev-badge" color={r.severity === 'high' ? 'red' : r.severity === 'medium' ? 'yellow' : 'gray'}>
                        {r.severity}
                      </Badge>
                    </Table.Td>
                    <Table.Td className="cap">{r.sentiment}</Table.Td>
                    <Table.Td className="col-text">{r.summary}</Table.Td>
                    <Table.Td className="col-text">{r.suggestedAction}</Table.Td>
                    <Table.Td className="cap">{r.status}</Table.Td>
                  </Table.Tr>
                ))
              )}
            </Table.Tbody>
          </Table>
        </Paper>
      </Stack>
    </Container>
  );
}
