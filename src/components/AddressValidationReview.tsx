import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { AddressValidationCandidate } from '../api/types';
import type { AddressReviewRow } from '../importAddresses/review';
import { colors } from '../theme/colors';

interface Props {
  rows: AddressReviewRow[];
  disabled?: boolean;
  onAddressChange: (id: string, address: string) => void;
  onRetry: (id: string) => void;
  onConfirm: (id: string, candidate: AddressValidationCandidate) => void;
  onRemove: (id: string) => void;
  onEditConfirmed: (id: string) => void;
}

export function AddressValidationReview({
  rows,
  disabled = false,
  onAddressChange,
  onRetry,
  onConfirm,
  onRemove,
  onEditConfirmed,
}: Props) {
  return (
    <View style={styles.list}>
      {rows.map((row, index) => (
        <View key={row.id} style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.rowTitle}>Endereço {index + 1}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remover endereço ${index + 1}`}
              hitSlop={8}
              disabled={disabled}
              onPress={() => onRemove(row.id)}
            >
              <Ionicons name="trash-outline" size={20} color={colors.danger} />
            </Pressable>
          </View>

          {row.status === 'confirmed' ? (
            <>
              {row.originalAddress !== row.address ? (
                <Text style={styles.originalAddress}>Você informou: {row.originalAddress}</Text>
              ) : null}
              <Text style={styles.confirmedAddress}>{row.address}</Text>
              <View style={styles.statusRow}>
                <Ionicons name="checkmark-circle" size={17} color={colors.success} />
                <Text style={styles.confirmedText}>Endereço confirmado</Text>
                <Pressable disabled={disabled} onPress={() => onEditConfirmed(row.id)}>
                  <Text style={styles.editText}>Editar</Text>
                </Pressable>
              </View>
              {row.description.trim() ? (
                <Text style={styles.description}>Detalhe: {row.description}</Text>
              ) : null}
            </>
          ) : (
            <>
              <TextInput
                style={styles.addressInput}
                value={row.address}
                editable={!disabled && row.status !== 'checking'}
                onChangeText={(value) => onAddressChange(row.id, value)}
                placeholder="Digite o endereço"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="sentences"
              />
              {row.description.trim() ? (
                <Text style={styles.description}>Detalhe: {row.description}</Text>
              ) : null}

              {row.status === 'checking' ? (
                <Text style={styles.neutralText}>Verificando endereço…</Text>
              ) : null}
              {row.status === 'not_found' ? (
                <Text style={styles.errorText}>
                  Não encontramos uma sugestão. O texto continua aqui: edite e tente novamente ou remova esta linha.
                </Text>
              ) : null}
              {row.status === 'unavailable' ? (
                <Text style={styles.errorText}>
                  A verificação está indisponível no momento. Tente novamente; este endereço não foi descartado.
                </Text>
              ) : null}
              {row.status === 'pending' ? (
                <Text style={styles.neutralText}>Ainda precisa ser verificado.</Text>
              ) : null}

              {row.status === 'found' ? (
                <View style={styles.candidates}>
                  <Text style={styles.candidatesTitle}>Confira o resultado e confirme o correto:</Text>
                  {row.candidates.map((candidate, candidateIndex) => (
                    <View key={`${candidate.address}-${candidateIndex}`} style={styles.candidate}>
                      <Text style={styles.candidateAddress}>{candidate.address}</Text>
                      {candidate.partial_match ? (
                        <Text style={styles.warningText}>
                          Correspondência aproximada; confira antes de usar.
                        </Text>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        disabled={disabled}
                        style={styles.confirmButton}
                        onPress={() => onConfirm(row.id, candidate)}
                      >
                        <Text style={styles.confirmButtonText}>Confirmar este endereço</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : null}

              {row.status !== 'checking' ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={disabled || !row.address.trim()}
                  style={styles.retryButton}
                  onPress={() => onRetry(row.id)}
                >
                  <Ionicons name="search-outline" size={16} color={colors.accent} />
                  <Text style={styles.retryText}>Verificar novamente</Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 14,
    gap: 10,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  originalAddress: { color: colors.textMuted, fontSize: 12 },
  confirmedAddress: { color: colors.text, fontSize: 15, fontWeight: '600' },
  addressInput: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    color: colors.text,
    borderRadius: 9,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  description: { color: colors.textMuted, fontSize: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  confirmedText: { color: colors.success, fontSize: 12, fontWeight: '600', flex: 1 },
  editText: { color: colors.accent, fontSize: 12, fontWeight: '700', padding: 4 },
  neutralText: { color: colors.textMuted, fontSize: 12 },
  errorText: { color: colors.dangerMuted, fontSize: 12, lineHeight: 17 },
  warningText: { color: colors.dangerMuted, fontSize: 12, lineHeight: 17 },
  candidates: { gap: 8 },
  candidatesTitle: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  candidate: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 9,
    gap: 8,
  },
  candidateAddress: { color: colors.text, fontSize: 14, lineHeight: 20 },
  confirmButton: {
    alignSelf: 'flex-start',
    minHeight: 38,
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: 8,
    paddingHorizontal: 12,
  },
  confirmButtonText: { color: colors.onAccent, fontSize: 12, fontWeight: '700' },
  retryButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 4,
  },
  retryText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
});
