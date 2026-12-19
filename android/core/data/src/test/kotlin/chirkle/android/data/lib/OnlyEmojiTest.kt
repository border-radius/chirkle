package chirkle.android.data.lib

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Big emoji (the message changes, 09): the web's tests/unit/lib/messages.test.ts "onlyEmoji", case for case.
class OnlyEmojiTest {
    @Test fun `emoji alone, one or several, with spaces, flags, skin tones and joiners`() {
        for (t in listOf("🎉", "👍 ❤️ 😂", "🇫🇷", "👋🏽", "👨‍👩‍👧", " 🔥🔥 ", "☀️", "©️")) assertTrue(t, onlyEmoji(t))
    }

    @Test fun `not text, digits, a keycap without a pictograph or nothing`() {
        for (t in listOf("hi 👋", "123", "#", "", "   ", "@ada 🎉", "1️⃣", "é")) assertFalse(t, onlyEmoji(t))
    }
}
