/**
 * A stand-in for @expo/ui/swift-ui's Menu, for tests of the native ContentMenu
 * (goodparts-i4h). Jest resolves `.ios.tsx`, and the real views are native. This keeps what a
 * test can assert on: the trigger's accessible name, hint and disabled state come from its
 * modifiers, the items appear once it is pressed, and pressing one runs it and closes the menu.
 *
 * Use: jest.mock('@expo/ui/swift-ui', () => require('<path>/swiftUiMenuMock').swiftUiMenuMock());
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';

type Modifier = { $type: string; [key: string]: unknown };

function modifierValue(modifiers: readonly Modifier[] | undefined, type: string, key: string): unknown {
  return modifiers?.find((m) => m.$type === type)?.[key];
}

const CloseMenu = createContext<() => void>(() => undefined);

export function swiftUiMenuMock() {
  function Host({ children, style }: { children: ReactNode; style?: object }) {
    return <View style={style}>{children}</View>;
  }

  function Menu({ label, children, modifiers }: { label: ReactNode; children: ReactNode; modifiers?: Modifier[] }) {
    const [open, setOpen] = useState(false);
    const disabled = modifierValue(modifiers, 'disabled', 'disabled') === true;
    return (
      <View>
        <Pressable
          testID="swiftui-menu-trigger"
          accessibilityRole="button"
          accessibilityLabel={modifierValue(modifiers, 'accessibilityLabel', 'label') as string}
          accessibilityHint={modifierValue(modifiers, 'accessibilityHint', 'hint') as string}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => setOpen(true)}
        >
          {label}
        </Pressable>
        {open ? <CloseMenu.Provider value={() => setOpen(false)}>{children}</CloseMenu.Provider> : null}
      </View>
    );
  }

  function Button({
    label,
    role,
    onPress,
    children,
    modifiers,
  }: {
    label?: string;
    role?: string;
    onPress?: () => void;
    children?: ReactNode;
    modifiers?: Modifier[];
  }) {
    const close = useContext(CloseMenu);
    return (
      <Pressable
        testID={`swiftui-button-${role ?? 'default'}`}
        accessibilityRole="button"
        accessibilityLabel={(modifierValue(modifiers, 'accessibilityLabel', 'label') as string) ?? label}
        onPress={() => {
          close();
          onPress?.();
        }}
      >
        {label ? <RNText>{label}</RNText> : children}
      </Pressable>
    );
  }

  function Text({ children }: { children?: ReactNode }) {
    return <RNText>{children}</RNText>;
  }

  return {
    Host,
    Menu,
    Button,
    Text,
    Image: () => null,
    Divider: () => <View testID="swiftui-divider" />,
  };
}
