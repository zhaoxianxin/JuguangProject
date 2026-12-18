import React from "react";
import { Modal, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, colors, s } from "../ui";
import { legal } from "./config";
export default function LegalDocument({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const doc = legal.documents.find((x) => x.id === id);
  return (
    <Modal visible={!!doc} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.screen}>
        <View style={{ padding: 20, flex: 1 }}>
          <Text style={s.title}>{doc?.title}</Text>
          <ScrollView
            style={{ marginVertical: 16 }}
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            <Text style={s.sub}>
              版本 {legal.version} · 生效日期 {legal.effectiveDate}
            </Text>
            <Text style={[s.sub, { color: colors.warm }]}>{legal.notice}</Text>
            {doc?.sections.map((section) => (
              <View key={section.title} style={{ marginTop: 24 }}>
                <Text style={s.label}>{section.title}</Text>
                {section.paragraphs.map((p, i) => (
                  <Text
                    key={i}
                    style={{
                      color: colors.text,
                      fontSize: 14,
                      lineHeight: 25,
                      marginTop: 12,
                    }}
                  >
                    {p}
                  </Text>
                ))}
              </View>
            ))}
            <Text style={s.sub}>
              运营主体：{legal.operator}
              {"\n"}联系方式：{legal.contact}
            </Text>
          </ScrollView>
          <Button title="返回" onPress={onClose} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
