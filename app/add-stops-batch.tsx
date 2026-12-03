import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { AddressValidationCandidate } from '../src/api/types';
import { AddressValidationReview } from '../src/components/AddressValidationReview';
import { createAddressReviewRows, confirmAddressCandidate, validateAddressRows, type AddressReviewRow } from '../src/importAddresses/review';
import { SafeAreaScreen } from '../src/components/SafeAreaScreen';
import { useStops } from '../src/stops/StopsContext';
import { colors } from '../src/theme/colors';

export default function AddStopsBatch() {
  const { addStops, locationHint, setLocationHint } = useStops();
  const [text, setText] = useState('');
  const [review, setReview] = useState<AddressReviewRow[]>([]);
  const [hasReview, setHasReview] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState('');

  async function handleCheck() {
    const lines = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    if (lines.length > 50) {
      setError('Verifique até 50 endereços por vez. Divida a lista e tente novamente.');
      return;
    }
    setError('');
    const rows = createAddressReviewRows(lines.map((address) => ({ address, description: '' })));
    setHasReview(true);
    setReview(rows.map((row) => ({ ...row, status: 'checking' })));
    setIsChecking(true);
    setReview(await validateAddressRows(rows, locationHint));
    setIsChecking(false);
  }

  function updateRow(id: string, updater: (row: AddressReviewRow) => AddressReviewRow) {
    setReview((current) => current.map((row) => row.id === id ? updater(row) : row));
  }

  function confirmCandidate(id: string, candidate: AddressValidationCandidate) {
    updateRow(id, (row) => confirmAddressCandidate(row, candidate));
  }

  async function retryRow(id: string) {
    const row = review.find((item) => item.id === id);
    if (!row) return;
    updateRow(id, (item) => ({ ...item, status: 'checking' }));
    const result = await validateAddressRows([row], locationHint);
    if (result[0]) updateRow(id, () => result[0]);
  }

  function handleAdd() {
    const confirmed = review.filter((row) => row.status === 'confirmed');
    if (!confirmed.length || confirmed.length !== review.length) return;
    addStops(confirmed.map(({ address, description }) => ({ address, description })), 'add');
    const latestCoordinates = confirmed[confirmed.length - 1]?.confirmedCoordinates;
    if (latestCoordinates) setLocationHint(latestCoordinates);
    router.dismissTo('/otimizar');
  }

  return (
    <SafeAreaScreen style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Adicionar em lote</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fechar"
          hitSlop={8}
          style={styles.closeButton}
          onPress={() => router.back()}
        >
          <Ionicons name="close" size={20} color={colors.textMuted} />
          <Text style={styles.closeText}>Fechar</Text>
        </Pressable>
      </View>

      <Text style={styles.instructions}>Cole ou digite um endereço por linha. Cada resultado precisa ser conferido.</Text>

      {!hasReview ? <TextInput
        style={styles.textarea}
        placeholder={'Rua das Flores, 123\nAv. Paulista, 1000\n...'}
        placeholderTextColor={colors.textMuted}
        multiline
        autoFocus
        value={text}
        onChangeText={setText}
      /> : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {isChecking ? <ActivityIndicator color={colors.accent} /> : null}
      {hasReview ? (
        <ScrollView style={styles.reviewScroll} contentContainerStyle={styles.reviewContent} keyboardShouldPersistTaps="handled">
          {review.length ? <Text style={styles.reviewSummary}>
            Confirmados: {review.filter((row) => row.status === 'confirmed').length} de {review.length}. Linhas não encontradas ficam aqui até serem corrigidas ou removidas.
          </Text> : <Text style={styles.reviewSummary}>Nenhum endereço na revisão. Volte e cole uma lista para começar.</Text>}
          {review.length ? <AddressValidationReview
            rows={review}
            disabled={isChecking}
            onAddressChange={(id, address) => updateRow(id, (row) => ({ ...row, address, status: 'pending', candidates: [], confirmedCoordinates: undefined }))}
            onRetry={(id) => void retryRow(id)}
            onConfirm={confirmCandidate}
            onRemove={(id) => setReview((current) => current.filter((row) => row.id !== id))}
            onEditConfirmed={(id) => updateRow(id, (row) => ({ ...row, status: 'pending', candidates: [], confirmedCoordinates: undefined }))}
          /> : null}
        </ScrollView>
      ) : null}

      <Pressable
        style={[styles.addButton, ((!hasReview && !text.trim()) || isChecking || (hasReview && (!review.length || review.some((row) => row.status !== 'confirmed')))) && styles.buttonDisabled]}
        disabled={isChecking || (hasReview ? (!review.length || review.some((row) => row.status !== 'confirmed')) : !text.trim())}
        onPress={hasReview ? handleAdd : () => void handleCheck()}
      >
        <Text style={styles.addButtonText}>{hasReview ? `Adicionar ${review.length} paradas confirmadas` : 'Verificar endereços'}</Text>
      </Pressable>
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.background,
    paddingHorizontal: 24,
    paddingVertical: 12,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
  },
  closeButton: {
    minHeight: 44,
    minWidth: 76,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  closeText: {
    color: colors.textMuted,
    fontWeight: '600',
    fontSize: 14,
    paddingRight: 4,
  },
  title: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    flex: 1,
  },
  instructions: {
    color: colors.textMuted,
    fontSize: 13,
  },
  textarea: {
    minHeight: 220,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: 10,
    padding: 14,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  addButton: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    padding: 14,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  addButtonText: {
    color: colors.onAccent,
    fontWeight: '600',
    fontSize: 16,
    paddingRight: 4,
    width: '100%',
    textAlign: 'center',
  },
  reviewScroll: { flex: 1, width: '100%' },
  reviewContent: { gap: 10, paddingBottom: 12 },
  reviewSummary: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.danger, fontSize: 13 },
});
