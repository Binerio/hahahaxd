import { findByProps, findByStoreName } from "@vendetta/metro";
import { after } from "@vendetta/patcher";
import { storage } from "@vendetta/plugin";
import { useProxy } from "@vendetta/storage";
import { showToast } from "@vendetta/ui/toasts";
import { React, ReactNative as RN } from "@vendetta/metro/common";

const { useState, useCallback } = React;
const { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Alert } = RN;

// ─── Storage defaults ──────────────────────────────────────────────────────────
storage.swaps ??= {};
storage.enabled ??= true;

// ─── Metro modules ─────────────────────────────────────────────────────────────
const UserStore = findByStoreName("UserStore");
const AvatarUtils = findByProps("getUserAvatarURL", "getAvatarURL");
const BannerUtils = findByProps("getUserBannerURL");
const UserProfileStore = findByStoreName("UserProfileStore");

const patches = [];
const profileCache = {};

// ─── Helpers ───────────────────────────────────────────────────────────────────
function buildAvatarURL(userId, avatarHash, size = 256) {
    if (!avatarHash) return null;
    const ext = avatarHash.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${userId}/${avatarHash}.${ext}?size=${size}`;
}

function buildBannerURL(userId, bannerHash, size = 600) {
    if (!bannerHash) return null;
    const ext = bannerHash.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/banners/${userId}/${bannerHash}.${ext}?size=${size}`;
}

async function fetchUserProfile(targetId) {
    const token = findByProps("getToken")?.getToken?.();
    if (!token) throw new Error("No token available");
    const res = await fetch(`https://discord.com/api/v10/users/${targetId}/profile`, {
        headers: { Authorization: token, "Content-Type": "application/json" },
    });
    if (!res.ok) throw new Error(`API error ${res.status}`);
    return res.json();
}

async function ensureProfileCached(targetId) {
    if (profileCache[targetId]) return profileCache[targetId];
    try {
        const data = await fetchUserProfile(targetId);
        profileCache[targetId] = data;
        return data;
    } catch (e) {
        console.error("[ProfileSwap] Failed to fetch profile:", e);
        return null;
    }
}

function applySwap(user, swap) {
    if (!user || !swap?.targetId) return user;
    const cached = profileCache[swap.targetId];
    if (!cached) { ensureProfileCached(swap.targetId); return user; }

    const targetUser = cached.user ?? {};
    const targetProfile = cached.user_profile ?? {};
    const overridden = { ...user };

    if (swap.replaceAvatar && targetUser.avatar !== undefined) {
        overridden.avatar = targetUser.avatar;
        overridden._swapAvatarUserId = swap.targetId;
    }
    if (swap.replaceBanner && targetUser.banner !== undefined) {
        overridden.banner = targetUser.banner;
        overridden._swapBannerUserId = swap.targetId;
    }
    if (swap.replaceAccentColor && targetUser.accent_color !== undefined) {
        overridden.accent_color = targetUser.accent_color;
    }
    if (swap.replaceDecorations) {
        overridden._swapProfileEffect = targetProfile.profile_effect ?? null;
        overridden._swapAvatarDecoration = targetProfile.avatar_decoration_data ?? null;
    }
    if (swap.replaceBio && targetProfile.bio !== undefined) {
        overridden.bio = targetProfile.bio;
    }
    return overridden;
}

// ─── Styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
    container: { flex: 1 },
    card: {
        backgroundColor: "rgba(255,255,255,0.05)",
        borderRadius: 12,
        marginHorizontal: 16,
        marginBottom: 12,
        padding: 14,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.1)",
    },
    cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
    cardTitle: { color: "#fff", fontWeight: "700", fontSize: 15 },
    cardSubtitle: { color: "#B5BAC1", fontSize: 12, marginBottom: 10 },
    input: {
        backgroundColor: "rgba(0,0,0,0.3)",
        borderRadius: 8,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.15)",
        color: "#fff",
        paddingHorizontal: 12,
        paddingVertical: 8,
        fontSize: 14,
        marginBottom: 8,
        fontFamily: "monospace",
    },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 4 },
    rowLabel: { color: "#B5BAC1", fontSize: 13 },
    btn: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
    btnPrimary: { backgroundColor: "#5865F2" },
    btnDanger: { backgroundColor: "rgba(237,66,69,0.2)", borderWidth: 1, borderColor: "#ED4245" },
    btnText: { color: "#fff", fontWeight: "600", fontSize: 13 },
    btnDangerText: { color: "#ED4245", fontWeight: "600", fontSize: 13 },
    addCard: {
        marginHorizontal: 16,
        marginBottom: 16,
        backgroundColor: "rgba(88,101,242,0.1)",
        borderRadius: 12,
        padding: 14,
        borderWidth: 1,
        borderColor: "rgba(88,101,242,0.4)",
    },
    addTitle: { color: "#fff", fontWeight: "700", fontSize: 15, marginBottom: 4 },
    hint: { color: "#72767D", fontSize: 11, marginTop: 2 },
    sectionHeader: {
        color: "#B5BAC1", fontSize: 11, fontWeight: "700",
        textTransform: "uppercase", letterSpacing: 0.8,
        marginHorizontal: 16, marginTop: 16, marginBottom: 8,
    },
    emptyState: { alignItems: "center", paddingVertical: 32, opacity: 0.5 },
    emptyText: { color: "#B5BAC1", fontSize: 14 },
    toggleRow: {
        flexDirection: "row", alignItems: "center",
        marginHorizontal: 16, marginBottom: 12,
        backgroundColor: "rgba(255,255,255,0.05)",
        borderRadius: 12, padding: 14,
        justifyContent: "space-between",
        borderWidth: 1, borderColor: "rgba(255,255,255,0.1)",
    },
    toggleLabel: { color: "#fff", fontWeight: "600", fontSize: 14 },
    toggleSub: { color: "#72767D", fontSize: 12, marginTop: 2 },
});

// ─── Components ────────────────────────────────────────────────────────────────
const OPTS = ["replaceAvatar", "replaceBanner", "replaceDecorations", "replaceAccentColor", "replaceBio"];
const LABELS = {
    replaceAvatar: "Avatar",
    replaceBanner: "Banner",
    replaceDecorations: "Accessories & effects",
    replaceAccentColor: "Accent color",
    replaceBio: "Bio",
};

function Switch({ value, onValueChange }) {
    return (
        <RN.Switch
            value={value}
            onValueChange={onValueChange}
            trackColor={{ false: "#4E5058", true: "#5865F2" }}
            thumbColor="#fff"
        />
    );
}

function SwapCard({ sourceId, swap, onUpdate, onDelete }) {
    const [editing, setEditing] = useState(false);
    const [localTarget, setLocalTarget] = useState(swap.targetId ?? "");
    const [localAlias, setLocalAlias] = useState(swap.alias ?? "");
    const [fetching, setFetching] = useState(false);

    const cached = profileCache[swap.targetId];
    const targetName = cached?.user?.global_name ?? cached?.user?.username ?? swap.targetId ?? "—";

    const handleSave = useCallback(async () => {
        if (!localTarget.match(/^\d{17,20}$/)) {
            showToast("Target ID must be a valid Discord snowflake (17–20 digits)");
            return;
        }
        setFetching(true);
        try {
            await ensureProfileCached(localTarget);
            onUpdate({ ...swap, targetId: localTarget, alias: localAlias });
            setEditing(false);
            showToast("Swap saved & profile cached!");
        } catch (e) {
            showToast("Failed to fetch target profile. Check the ID.");
        } finally {
            setFetching(false);
        }
    }, [localTarget, localAlias, swap]);

    return (
        <View style={styles.card}>
            <View style={styles.cardHeader}>
                <View>
                    <Text style={styles.cardTitle}>{swap.alias || `Source: ${sourceId}`}</Text>
                    <Text style={styles.cardSubtitle}>
                        → {swap.targetId ? `${targetName} (${swap.targetId})` : "No target set"}
                    </Text>
                </View>
                <View style={{ flexDirection: "row", gap: 8 }}>
                    <TouchableOpacity
                        style={[styles.btn, { backgroundColor: "rgba(255,255,255,0.08)", paddingHorizontal: 10 }]}
                        onPress={() => setEditing(!editing)}
                    >
                        <Text style={[styles.btnText, { fontSize: 12 }]}>{editing ? "Cancel" : "Edit"}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.btn, styles.btnDanger, { paddingHorizontal: 10 }]}
                        onPress={() => Alert.alert("Remove swap", `Remove swap for ${sourceId}?`, [
                            { text: "Cancel", style: "cancel" },
                            { text: "Remove", style: "destructive", onPress: onDelete },
                        ])}
                    >
                        <Text style={[styles.btnDangerText, { fontSize: 12 }]}>Remove</Text>
                    </TouchableOpacity>
                </View>
            </View>

            {editing ? (
                <View>
                    <Text style={[styles.hint, { marginBottom: 6, color: "#B5BAC1" }]}>Target Discord ID</Text>
                    <TextInput
                        style={styles.input}
                        value={localTarget}
                        onChangeText={setLocalTarget}
                        placeholder="Target user ID (e.g. 298454268287369217)"
                        placeholderTextColor="#72767D"
                        keyboardType="numeric"
                        maxLength={20}
                    />
                    <Text style={[styles.hint, { marginBottom: 6, color: "#B5BAC1" }]}>Label (optional)</Text>
                    <TextInput
                        style={styles.input}
                        value={localAlias}
                        onChangeText={setLocalAlias}
                        placeholder="Friendly name for this swap"
                        placeholderTextColor="#72767D"
                    />
                    <Text style={[styles.sectionHeader, { marginHorizontal: 0, marginTop: 10, marginBottom: 6 }]}>Replace</Text>
                    {OPTS.map((opt) => (
                        <View key={opt} style={styles.row}>
                            <Text style={styles.rowLabel}>{LABELS[opt]}</Text>
                            <Switch value={swap[opt] ?? true} onValueChange={(v) => onUpdate({ ...swap, [opt]: v })} />
                        </View>
                    ))}
                    <TouchableOpacity
                        style={[styles.btn, styles.btnPrimary, { marginTop: 12 }]}
                        onPress={handleSave}
                        disabled={fetching}
                    >
                        <Text style={styles.btnText}>{fetching ? "Fetching profile…" : "Save swap"}</Text>
                    </TouchableOpacity>
                </View>
            ) : (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    {OPTS.filter((o) => swap[o] !== false).map((o) => (
                        <View key={o} style={{
                            backgroundColor: "rgba(88,101,242,0.2)",
                            borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3,
                            borderWidth: 1, borderColor: "rgba(88,101,242,0.4)",
                        }}>
                            <Text style={{ color: "#949CF7", fontSize: 11, fontWeight: "600" }}>{LABELS[o]}</Text>
                        </View>
                    ))}
                </View>
            )}
        </View>
    );
}

function AddSwapForm({ onAdd }) {
    const [sourceId, setSourceId] = useState("");
    const [expanded, setExpanded] = useState(false);

    const handleAdd = () => {
        if (!sourceId.match(/^\d{17,20}$/)) {
            showToast("Source ID must be a valid Discord snowflake (17–20 digits)");
            return;
        }
        if (storage.swaps[sourceId]) {
            showToast("A swap for this ID already exists");
            return;
        }
        onAdd(sourceId, {
            targetId: "", alias: "",
            replaceAvatar: true, replaceBanner: true,
            replaceDecorations: true, replaceAccentColor: true, replaceBio: false,
        });
        setSourceId("");
        setExpanded(false);
        showToast("Swap added — tap Edit to set the target ID");
    };

    return (
        <View style={styles.addCard}>
            <TouchableOpacity onPress={() => setExpanded(!expanded)} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <View>
                    <Text style={styles.addTitle}>+ Add new swap</Text>
                    <Text style={[styles.hint, { color: "#949CF7" }]}>Replace one user's profile with another's</Text>
                </View>
                <Text style={{ color: "#949CF7", fontSize: 20, lineHeight: 24 }}>{expanded ? "−" : "+"}</Text>
            </TouchableOpacity>

            {expanded && (
                <View style={{ marginTop: 12 }}>
                    <Text style={[styles.hint, { marginBottom: 6, color: "#B5BAC1" }]}>
                        Source Discord ID (the user you want to disguise)
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={sourceId}
                        onChangeText={setSourceId}
                        placeholder="Source user ID (e.g. 123456789012345678)"
                        placeholderTextColor="#72767D"
                        keyboardType="numeric"
                        maxLength={20}
                    />
                    <Text style={styles.hint}>Tip: long-press a user → Copy ID (requires Developer Mode)</Text>
                    <TouchableOpacity style={[styles.btn, styles.btnPrimary, { marginTop: 10 }]} onPress={handleAdd}>
                        <Text style={styles.btnText}>Add swap</Text>
                    </TouchableOpacity>
                </View>
            )}
        </View>
    );
}

function Settings() {
    useProxy(storage);
    const [, forceUpdate] = useState(0);
    const refresh = () => forceUpdate((n) => n + 1);
    const swapEntries = Object.entries(storage.swaps ?? {});

    return (
        <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 40, paddingTop: 8 }}>
            <View style={styles.toggleRow}>
                <View>
                    <Text style={styles.toggleLabel}>ProfileSwap enabled</Text>
                    <Text style={styles.toggleSub}>{storage.enabled ? "Swaps are active" : "All swaps paused"}</Text>
                </View>
                <Switch value={storage.enabled ?? true} onValueChange={(v) => { storage.enabled = v; refresh(); }} />
            </View>

            <AddSwapForm onAdd={(id, defaults) => { storage.swaps[id] = defaults; refresh(); }} />

            <Text style={styles.sectionHeader}>Active swaps ({swapEntries.length})</Text>

            {swapEntries.length === 0 ? (
                <View style={styles.emptyState}>
                    <Text style={styles.emptyText}>No swaps yet</Text>
                    <Text style={[styles.hint, { marginTop: 4 }]}>Add one above to get started</Text>
                </View>
            ) : swapEntries.map(([sourceId, swap]) => (
                <SwapCard
                    key={sourceId}
                    sourceId={sourceId}
                    swap={swap}
                    onUpdate={(updated) => { storage.swaps[sourceId] = updated; refresh(); }}
                    onDelete={() => { delete storage.swaps[sourceId]; refresh(); }}
                />
            ))}

            <Text style={[styles.hint, { textAlign: "center", marginTop: 16 }]}>
                {Object.keys(profileCache).length} profile(s) cached this session
            </Text>
        </ScrollView>
    );
}

// ─── Patching ──────────────────────────────────────────────────────────────────
function patchAll() {
    if (UserStore?.getUser) {
        patches.push(after("getUser", UserStore, ([userId], user) => {
            if (!storage.enabled || !user) return user;
            const swap = storage.swaps[userId];
            return swap ? applySwap(user, swap) : user;
        }));
    }

    if (AvatarUtils?.getUserAvatarURL) {
        patches.push(after("getUserAvatarURL", AvatarUtils, ([user], originalURL) => {
            if (!storage.enabled || !user) return originalURL;
            const swap = storage.swaps[user.id];
            if (!swap?.replaceAvatar || !swap.targetId) return originalURL;
            const cached = profileCache[swap.targetId];
            if (!cached) { ensureProfileCached(swap.targetId); return originalURL; }
            return buildAvatarURL(swap.targetId, cached.user?.avatar) ?? originalURL;
        }));
    }

    if (BannerUtils?.getUserBannerURL) {
        patches.push(after("getUserBannerURL", BannerUtils, ([user], originalURL) => {
            if (!storage.enabled || !user) return originalURL;
            const swap = storage.swaps[user.id];
            if (!swap?.replaceBanner || !swap.targetId) return originalURL;
            const cached = profileCache[swap.targetId];
            if (!cached) { ensureProfileCached(swap.targetId); return originalURL; }
            return buildBannerURL(swap.targetId, cached.user?.banner) ?? originalURL;
        }));
    }

    if (UserProfileStore?.getUserProfile) {
        patches.push(after("getUserProfile", UserProfileStore, ([userId], profile) => {
            if (!storage.enabled) return profile;
            const swap = storage.swaps[userId];
            if (!swap?.replaceDecorations || !swap.targetId || !profile) return profile;
            const cached = profileCache[swap.targetId];
            if (!cached) return profile;
            const tp = cached.user_profile ?? {};
            return {
                ...profile,
                profileEffect: tp.profile_effect ?? profile.profileEffect,
                avatarDecorationData: tp.avatar_decoration_data ?? profile.avatarDecorationData,
            };
        }));
    }
}

// ─── Plugin export ─────────────────────────────────────────────────────────────
export default {
    onLoad() {
        patchAll();
        showToast("ProfileSwap loaded");
    },
    onUnload() {
        patches.forEach((p) => p());
        patches.length = 0;
        Object.keys(profileCache).forEach((k) => delete profileCache[k]);
    },
    settings: Settings,
};
