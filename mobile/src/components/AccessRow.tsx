import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Card, Txt } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { IloqLog } from '@/lib/api';
import { fonts, useTheme } from '@/lib/theme';

/** Une ligne du journal d'accès iLOQ : qui, quelle serrure, quand, autorisé / refusé. */
export function AccessRow({ log, timeZone }: { log: IloqLog; timeZone?: string }) {
  const { colors } = useTheme();
  const ok = log.authorized;

  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: 21,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: ok ? colors.successBg : colors.dangerBg,
        }}
      >
        <Ionicons
          name={ok ? 'key-outline' : 'close-circle-outline'}
          size={22}
          color={ok ? colors.successTxt : colors.dangerTxt}
        />
      </View>

      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="body" numberOfLines={1} style={{ fontFamily: fonts.bold }}>
          {log.person}
        </Txt>
        <Txt variant="caption" color="txtSub" numberOfLines={1}>
          {log.lockName}
        </Txt>
        <Txt variant="caption" color="muted">
          {formatDateTime(log.timestamp, timeZone)}
        </Txt>
      </View>

      <Badge label={ok ? 'Autorisé' : 'Refusé'} tone={ok ? 'success' : 'danger'} />
    </Card>
  );
}
