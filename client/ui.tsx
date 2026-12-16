import * as React from "react";
import * as RN from "react-native";
import { translate, useLanguage } from "./i18n";

export const ActivityIndicator = RN.ActivityIndicator;
export const Image = RN.Image;
export const Modal = RN.Modal;
export const ScrollView = RN.ScrollView;
export const View = RN.View;

function localizeChildren(children: React.ReactNode): React.ReactNode {
  const parts = React.Children.toArray(children);
  const result: React.ReactNode[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer) {
      result.push(translate(buffer));
      buffer = "";
    }
  };
  for (const part of parts) {
    if (typeof part === "string" || typeof part === "number") {
      buffer += String(part);
    } else {
      flush();
      result.push(part);
    }
  }
  flush();
  return result.length === 1 ? result[0] : result;
}

export const Text = React.forwardRef(function Text(props: RN.TextProps, ref: React.Ref<RN.Text>) {
  useLanguage();
  return <RN.Text {...props} ref={ref}>{localizeChildren(props.children)}</RN.Text>;
}) as unknown as typeof RN.Text;

export const TextInput = React.forwardRef(function TextInput(props: RN.TextInputProps, ref: React.Ref<RN.TextInput>) {
  useLanguage();
  const next = { ...props };
  if (typeof props.placeholder === "string") next.placeholder = translate(props.placeholder);
  if (typeof props.accessibilityLabel === "string") next.accessibilityLabel = translate(props.accessibilityLabel);
  return <RN.TextInput {...next} ref={ref} />;
}) as unknown as typeof RN.TextInput;

export const Pressable = React.forwardRef(function Pressable(props: RN.PressableProps, ref: React.Ref<RN.View>) {
  useLanguage();
  const next = { ...props };
  if (typeof props.accessibilityLabel === "string") next.accessibilityLabel = translate(props.accessibilityLabel);
  return <RN.Pressable {...next} ref={ref} />;
}) as unknown as typeof RN.Pressable;

export const Switch = React.forwardRef(function Switch(props: RN.SwitchProps, ref: React.Ref<RN.Switch>) {
  useLanguage();
  const next = { ...props };
  if (typeof props.accessibilityLabel === "string") next.accessibilityLabel = translate(props.accessibilityLabel);
  return <RN.Switch {...next} ref={ref} />;
}) as unknown as typeof RN.Switch;
