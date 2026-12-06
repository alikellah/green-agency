import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleProp,
  Text,
  TextInput,
  TextInputInstance,
  TextInputProps,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, Palette, useTheme } from '@/lib/theme';
import { useT } from '@/lib/i18n';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// ─── Texte ────────────────────────────────────────────────────────────────────
type Variant = 'title' | 'heading' | 'body' | 'caption' | 'label';

const VARIANTS: Record<Variant, { fontSize: number; fontFamily: string; lineHeight: number; letterSpacing?: number }> = {
  title: { fontSize: 28, fontFamily: fonts.displayBlack, lineHeight: 34 },
  heading: { fontSize: 18, fontFamily: fonts.displayBlack, lineHeight: 24 },
  body: { fontSize: 15, fontFamily: fonts.body, lineHeight: 22 },
  // Petits textes : 13 px minimum et graisse Medium/Semibold pour rester lisibles.
  caption: { fontSize: 13, fontFamily: fonts.body, lineHeight: 18 },
  label: { fontSize: 12, fontFamily: fonts.bold, lineHeight: 16, letterSpacing: 0.8 },
};

interface TxtProps extends TextProps {
  variant?: Variant;
  color?: keyof Palette | string;
}

export function Txt({ variant = 'body', color = 'txt', style, ...rest }: TxtProps) {
  const { colors } = useTheme();
  const resolved = (colors as unknown as Record<string, string>)[color] ?? color;
  return <Text {...rest} style={[VARIANTS[variant], { color: resolved }, style]} />;
}

// ─── Écran ────────────────────────────────────────────────────────────────────
interface ScreenProps {
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
}

export function Screen({ children, scroll = true, refreshing = false, onRefresh, contentStyle }: ScreenProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const container: ViewStyle = { flex: 1, backgroundColor: colors.bg, paddingTop: insets.top };

  if (!scroll) return <View style={container}>{children}</View>;

  return (
    <View style={container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[{ padding: 20, paddingBottom: 32, gap: 16 }, contentStyle]}
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.lime} colors={[colors.lime]} />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </View>
  );
}

export function ScreenHeader({
  eyebrow,
  title,
  right,
  onBack,
}: {
  eyebrow?: string;
  title: string;
  right?: React.ReactNode;
  onBack?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={12}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingBottom: 2 }}
          accessibilityRole="button"
          accessibilityLabel="Retour"
        >
          <Ionicons name="arrow-back" size={20} color={colors.txt} />
          <Txt variant="caption" color="txtSub" style={{ fontFamily: fonts.semibold }}>
            Retour
          </Txt>
        </Pressable>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}>
          {eyebrow ? (
            <Txt variant="label" color="muted" style={{ textTransform: 'uppercase', marginBottom: 2 }}>
              {eyebrow}
            </Txt>
          ) : null}
          <Txt variant="title" numberOfLines={2}>
            {title}
          </Txt>
        </View>
        {right}
      </View>
    </View>
  );
}

// ─── Carte (style SmartLife Pro : fond contrasté + contour subtil) ───────────
export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: colors.surface,
          borderRadius: 20,
          padding: 16,
          borderWidth: 1,
          borderColor: colors.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Pastille d'icône carrée (fond teinté, sans contour). */
export function IconBox({
  icon,
  size = 44,
  bg,
  fg,
  round,
}: {
  icon: IconName;
  size?: number;
  bg?: string;
  fg?: string;
  round?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: round ? size / 2 : 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg ?? colors.surface2,
      }}
    >
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={fg ?? colors.txt} />
    </View>
  );
}

// ─── Badge ────────────────────────────────────────────────────────────────────
export type Tone = 'success' | 'danger' | 'neutral' | 'purple';

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const { colors } = useTheme();
  const palette = {
    success: { bg: colors.successBg, fg: colors.successTxt },
    danger: { bg: colors.dangerBg, fg: colors.dangerTxt },
    purple: { bg: colors.purpleBg, fg: colors.purpleTxt },
    neutral: { bg: colors.surface2, fg: colors.txtSub },
  }[tone];
  return (
    <View style={{ backgroundColor: palette.bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Txt variant="label" style={{ color: palette.fg, letterSpacing: 0.3 }}>
        {label}
      </Txt>
    </View>
  );
}

// ─── Tuile de statistique ─────────────────────────────────────────────────────
interface StatTileProps {
  icon: IconName;
  label: string;
  value: string;
  hint?: string;
  tone?: Tone;
}

export function StatTile({ icon, label, value, hint, tone = 'neutral' }: StatTileProps) {
  const { colors } = useTheme();
  const accent =
    tone === 'danger'
      ? colors.dangerTxt
      : tone === 'success'
        ? colors.successTxt
        : tone === 'purple'
          ? colors.purpleTxt
          : colors.txt;
  return (
    <Card style={{ flex: 1, minWidth: '45%', gap: 6 }}>
      <Ionicons name={icon} size={22} color={accent} />
      <Txt variant="heading" style={{ color: accent }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Txt>
      <Txt variant="caption" color="txtSub" numberOfLines={2}>
        {label}
      </Txt>
      {hint ? (
        <Txt variant="caption" color="muted" numberOfLines={1}>
          {hint}
        </Txt>
      ) : null}
    </Card>
  );
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
      <Txt variant="heading">{children}</Txt>
      {right}
    </View>
  );
}

// ─── Bouton ───────────────────────────────────────────────────────────────────
interface ButtonProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'purple' | 'outline' | 'danger';
  icon?: IconName;
}

export function Button({ title, onPress, loading, disabled, variant = 'primary', icon }: ButtonProps) {
  const { colors } = useTheme();
  const inactive = disabled || loading;

  const look = {
    primary: { bg: colors.lime, fg: colors.onLime },
    purple: { bg: colors.purple, fg: colors.onPurple },
    outline: { bg: colors.surface2, fg: colors.txt },
    danger: { bg: colors.dangerBg, fg: colors.dangerTxt },
  }[variant];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => ({
        backgroundColor: look.bg,
        borderRadius: 16,
        minHeight: 52,
        paddingHorizontal: 20,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        opacity: inactive ? 0.55 : pressed ? 0.85 : 1,
      })}
    >
      {loading ? (
        <ActivityIndicator color={look.fg} />
      ) : (
        <>
          <Txt variant="body" style={{ color: look.fg, fontFamily: fonts.bold }}>
            {title}
          </Txt>
          {icon ? <Ionicons name={icon} size={18} color={look.fg} /> : null}
        </>
      )}
    </Pressable>
  );
}

/** Petit bouton rond avec icône (ex : « + » dans un en-tête). */
export function IconButton({
  icon,
  onPress,
  label,
  primary = true,
  tone,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  primary?: boolean;
  tone?: 'lime' | 'purple' | 'neutral';
}) {
  const { colors } = useTheme();
  const resolved = tone ?? (primary ? 'lime' : 'neutral');
  const bg = resolved === 'purple' ? colors.purple : resolved === 'lime' ? colors.lime : colors.surface2;
  const fg = resolved === 'purple' ? colors.onPurple : resolved === 'lime' ? colors.onLime : colors.txt;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Ionicons name={icon} size={22} color={fg} />
    </Pressable>
  );
}

// ─── Champ de saisie (sans contour) ───────────────────────────────────────────
interface InputProps extends TextInputProps {
  label?: string;
  hint?: string;
}

export const Input = React.forwardRef<TextInputInstance, InputProps>(function Input(
  { label, hint, style, ...rest },
  ref
) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
          {label}
        </Txt>
      ) : null}
      <TextInput
        ref={ref}
        placeholderTextColor={colors.muted}
        {...rest}
        style={[
          {
            backgroundColor: colors.surface,
            borderRadius: 14,
            paddingHorizontal: 16,
            height: 52,
            fontFamily: fonts.body,
            fontSize: 16,
            color: colors.txt,
          } as TextStyle,
          style,
        ]}
      />
      {hint ? (
        <Txt variant="caption" color="muted">
          {hint}
        </Txt>
      ) : null}
    </View>
  );
});

// ─── Puces / contrôle segmenté (sans contour) ────────────────────────────────
export function Chip({
  label,
  active,
  onPress,
  icon,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  icon?: IconName;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 16,
        paddingVertical: 9,
        borderRadius: 999,
        backgroundColor: active ? colors.lime : colors.surface2,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {icon ? <Ionicons name={icon} size={16} color={active ? colors.onLime : colors.txt} /> : null}
      <Txt variant="caption" style={{ color: active ? colors.onLime : colors.txt, fontFamily: fonts.bold }}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
}

// ─── Ligne de réglage ─────────────────────────────────────────────────────────
export function ListRow({
  icon,
  title,
  subtitle,
  onPress,
  right,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  right?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
    >
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
        {icon ? <IconBox icon={icon} size={42} /> : null}
        <View style={{ flex: 1, gap: 1 }}>
          <Txt variant="body" numberOfLines={1} style={{ fontFamily: fonts.bold }}>
            {title}
          </Txt>
          {subtitle ? (
            <Txt variant="caption" color="txtSub" numberOfLines={2}>
              {subtitle}
            </Txt>
          ) : null}
        </View>
        {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null)}
      </Card>
    </Pressable>
  );
}

// ─── Feuille modale (formulaires) ─────────────────────────────────────────────
export function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="close" />
        <View
          style={{
            backgroundColor: colors.bg,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            maxHeight: '88%',
            paddingBottom: insets.bottom + 16,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20, paddingBottom: 8 }}>
            <Txt variant="heading" style={{ flex: 1 }}>
              {title}
            </Txt>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
              <Ionicons name="close" size={26} color={colors.txtSub} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 16 }}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── États vides / erreurs ────────────────────────────────────────────────────
export function EmptyState({ icon, title, text }: { icon: IconName; title: string; text?: string }) {
  const { colors } = useTheme();
  return (
    <Card style={{ alignItems: 'center', paddingVertical: 32, gap: 8 }}>
      <Ionicons name={icon} size={36} color={colors.muted} />
      <Txt variant="body" style={{ fontFamily: fonts.bold, textAlign: 'center' }}>
        {title}
      </Txt>
      {text ? (
        <Txt variant="caption" color="txtSub" style={{ textAlign: 'center' }}>
          {text}
        </Txt>
      ) : null}
    </Card>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  onDismiss,
}: {
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const [hidden, setHidden] = React.useState(false);

  React.useEffect(() => {
    setHidden(false);
  }, [message]);

  if (hidden) return null;

  const handleClose = () => {
    setHidden(true);
    onDismiss?.();
  };

  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: colors.dangerBg,
        borderRadius: 14,
        paddingVertical: 12,
        paddingLeft: 14,
        paddingRight: 10,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
      }}
    >
      <Ionicons name="alert-circle" size={20} color={colors.dangerTxt} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 6 }}>
        <Txt variant="caption" style={{ color: colors.dangerTxt, fontFamily: fonts.semibold }}>
          {message}
        </Txt>
        {onRetry ? (
          <Pressable onPress={onRetry} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
            <Txt variant="caption" style={{ color: colors.dangerTxt, fontFamily: fonts.bold }}>
              {t('common.retry')}
            </Txt>
          </Pressable>
        ) : null}
      </View>
      <Pressable
        onPress={handleClose}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
        style={{ padding: 2 }}
      >
        <Ionicons name="close" size={19} color={colors.dangerTxt} />
      </Pressable>
    </View>
  );
}

export function Loading() {
  const { colors } = useTheme();
  return (
    <View style={{ paddingVertical: 48, alignItems: 'center' }}>
      <ActivityIndicator size="large" color={colors.lime} />
    </View>
  );
}
