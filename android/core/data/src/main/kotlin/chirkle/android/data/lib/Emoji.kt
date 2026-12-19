// The emoji the picker offers (DESIGN.md §20.4), and the only ones a reaction may be: the same set as
// web/src/lib/emoji.ts and pb_hooks/lib/emoji.js (EmojiTest fails if they drift apart). Emoji 12 and older.
package chirkle.android.data.lib

class EmojiCategory(val name: String, val icon: String, emoji: String) {
    val emoji: List<String> = emoji.split(' ')
}

val EMOJI_CATEGORIES: List<EmojiCategory> = listOf(
    EmojiCategory(
        Strings.SMILEYS,
        "😀",
        "😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾 🙈 🙉 🙊",
    ),
    EmojiCategory(
        Strings.PEOPLE,
        "👋",
        "👋 🤚 🖐️ ✋ 🖖 👌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 💪 🧠 👀 👅 👄 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 🙋 🙇 🤦 🤷 💁 🙆 🙅 🕺 💃 👯 🏃 🚶",
    ),
    EmojiCategory(
        Strings.NATURE,
        "🐶",
        "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐜 🐢 🐍 🦎 🐙 🦑 🦀 🐠 🐟 🐬 🐳 🦈 🐊 🦒 🐘 🦔 🐾 🌵 🎄 🌲 🌳 🌴 🌱 🌿 🍀 🍁 🍂 🍃 🌷 🌹 🌺 🌸 🌼 🌻 🌞 🌝 🌚 🌙 🌎 🪐 ☀️ ⛅ ❄️ ☃️ ⛄ 🌈 🌊 💧 ☔",
    ),
    EmojiCategory(
        Strings.FOOD,
        "🍕",
        "🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🍆 🥔 🥕 🌽 🌶️ 🥒 🥦 🧄 🧅 🍄 🥜 🍞 🥐 🥖 🥨 🥯 🥞 🧇 🧀 🍖 🍗 🥩 🥓 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🥗 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🍤 🍙 🍚 🍘 🍥 🍦 🍧 🍨 🍩 🍪 🎂 🍰 🧁 🥧 🍫 🍬 🍭 🍮 🍯 🍼 ☕ 🍵 🧃 🥤 🍶 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🍾 🧊",
    ),
    EmojiCategory(
        Strings.ACTIVITIES,
        "⚽",
        "⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🥏 🎱 🏓 🏸 🏒 🥅 ⛳ 🏹 🎣 🥊 🥋 🎽 🛹 ⛸️ 🎿 🏂 🏆 🥇 🥈 🥉 🏅 🎖️ 🎫 🎪 🎭 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🎲 ♟️ 🎯 🎳 🎮 🎰 🧩 🎉 🎊 🎈 🎁 🎀 🎃 🎆 🎇 🧨",
    ),
    EmojiCategory(
        Strings.TRAVEL,
        "🚗",
        "🚗 🚕 🚙 🚌 🏎️ 🚓 🚑 🚒 🚚 🚜 🛵 🏍️ 🚲 🛴 🚨 🚃 🚄 🚂 ✈️ 🛫 🛬 🚀 🛸 🚁 ⛵ 🚤 🚢 ⚓ 🗺️ 🗽 🗼 🏰 🏯 🏟️ 🎡 🎢 🎠 ⛲ 🏖️ 🏝️ 🏜️ 🌋 ⛰️ 🏔️ 🏕️ 🏠 🏡 🏢 🏥 🏦 🏨 🏫 🏛️ ⛪ 🕌 🌃 🌆 🌇 🌉 🌌",
    ),
    EmojiCategory(
        Strings.OBJECTS,
        "💡",
        "⌚ 📱 💻 ⌨️ 🖥️ 🖨️ 🖱️ 💾 💿 📷 📸 🎥 📞 ☎️ 📺 📻 🎙️ ⏰ ⏳ 🔋 🔌 💡 🔦 🕯️ 💸 💵 💰 💳 💎 ⚖️ 🔧 🔨 🛠️ ⚙️ 🔩 🧲 🧪 🔬 🔭 💊 💉 🧬 🔑 🗝️ 🚪 🛋️ 🛏️ 🧸 ✉️ 📦 📫 📝 📁 📅 📌 📎 ✂️ 🔒 🔓 📚 📖 🔖 🏷️ 📈 📉 📊 🗑️ 🔔 🔕 📣 🕶️ 👓 👑 🎩 👟 👠 👕 👖 💼 🎒 ☂️",
    ),
    EmojiCategory(
        Strings.SYMBOLS,
        "❤️",
        "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 💢 💥 💫 💦 💨 💬 💭 💤 ✅ ❌ ❓ ❗ ‼️ ⁉️ ⚠️ 🚫 ⭕ 🔥 ✨ ⭐ 🌟 ⚡ 🎵 🎶 ➕ ➖ ✔️ ☑️ 🆗 🆒 🆕 🆙 🔝 ♻️ ⬆️ ⬇️ ➡️ ⬅️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🏁 🚩 🏳️ 🏴 🏳️‍🌈 🏴‍☠️",
    ),
)

/** Every emoji the picker offers. */
val EMOJI: Set<String> = EMOJI_CATEGORIES.flatMapTo(LinkedHashSet()) { it.emoji }

/** Quick reactions in a message's menu (§20.2). */
val QUICK_REACTIONS = listOf("👍", "❤️", "😂", "😮", "😢", "🎉")

/** How many recently used emoji the picker remembers. */
const val RECENT_MAX = 24

/**
 * A message that is only emoji, one or several, shows them large (the message changes, 09: web/src/lib/messages.ts
 * `onlyEmoji`): at least one pictograph or flag letter, and otherwise only skin tones, tags, joiners, variation selectors,
 * keycap marks and space. Extended_Pictographic as code point ranges: the JVM's and Android's regex engines don't agree
 * on that property.
 */
fun onlyEmoji(text: String): Boolean {
    var pictograph = false
    var i = 0
    while (i < text.length) {
        val c = text.codePointAt(i)
        i += Character.charCount(c)
        when {
            isPictograph(c) || c in 0x1F1E6..0x1F1FF -> pictograph = true
            c in 0x1F3FB..0x1F3FF || c in 0xE0020..0xE007F || c == 0x200D || c == 0xFE0F || c == 0x20E3 || Character.isWhitespace(c) -> Unit
            else -> return false
        }
    }
    return pictograph
}

/** Unicode's Extended_Pictographic, as ranges (emoji-data.txt): the symbols that are or may become emoji. */
private fun isPictograph(c: Int): Boolean =
    c == 0xA9 || c == 0xAE || c == 0x203C || c == 0x2049 || c == 0x2122 || c == 0x2139 ||
        c in 0x2194..0x2199 || c in 0x21A9..0x21AA || c in 0x231A..0x231B || c == 0x2328 || c == 0x2388 || c == 0x23CF ||
        c in 0x23E9..0x23F3 || c in 0x23F8..0x23FA || c == 0x24C2 || c in 0x25AA..0x25AB || c == 0x25B6 || c == 0x25C0 ||
        c in 0x25FB..0x25FE || c in 0x2600..0x2605 || c in 0x2607..0x2612 || c in 0x2614..0x2685 || c in 0x2690..0x2705 ||
        c in 0x2708..0x2712 || c == 0x2714 || c == 0x2716 || c == 0x271D || c == 0x2721 || c == 0x2728 || c in 0x2733..0x2734 ||
        c == 0x2744 || c == 0x2747 || c == 0x274C || c == 0x274E || c in 0x2753..0x2755 || c == 0x2757 || c in 0x2763..0x2767 ||
        c in 0x2795..0x2797 || c == 0x27A1 || c == 0x27B0 || c == 0x27BF || c in 0x2934..0x2935 || c in 0x2B05..0x2B07 ||
        c in 0x2B1B..0x2B1C || c == 0x2B50 || c == 0x2B55 || c == 0x3030 || c == 0x303D || c == 0x3297 || c == 0x3299 ||
        c in 0x1F000..0x1F0FF || c in 0x1F10D..0x1F10F || c == 0x1F12F || c in 0x1F16C..0x1F171 || c in 0x1F17E..0x1F17F ||
        c == 0x1F18E || c in 0x1F191..0x1F19A || c in 0x1F1AD..0x1F1E5 || c in 0x1F201..0x1F20F || c == 0x1F21A ||
        c == 0x1F22F || c in 0x1F232..0x1F23A || c in 0x1F23C..0x1F23F || c in 0x1F249..0x1F3FA || c in 0x1F400..0x1F53D ||
        c in 0x1F546..0x1F64F || c in 0x1F680..0x1F6FF || c in 0x1F774..0x1F77F || c in 0x1F7D5..0x1F7FF ||
        c in 0x1F80C..0x1F80F || c in 0x1F848..0x1F84F || c in 0x1F85A..0x1F85F || c in 0x1F888..0x1F88F ||
        c in 0x1F8AE..0x1F8FF || c in 0x1F90C..0x1F93A || c in 0x1F93C..0x1F945 || c in 0x1F947..0x1FAFF || c in 0x1FC00..0x1FFFD
