package chirkle.android.data.lib

import chirkle.android.data.model.Cursor
import chirkle.android.data.model.Message
import chirkle.android.data.model.MessageExpand
import chirkle.android.data.model.Pin
import chirkle.android.data.model.Posting
import chirkle.android.data.model.Reaction
import chirkle.android.data.model.Room
import chirkle.android.data.model.RoomExpand
import chirkle.android.data.model.RoomGroup
import chirkle.android.data.model.SendStatus
import chirkle.android.data.model.Shared
import chirkle.android.data.model.User
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** A hundred edge cases over core/data's pure helpers (2026-12-25 sweep). */
class EdgeCases100Test {
    private fun msg(id: String, created: String = "2026-10-10 12:00:00.000Z", author: String = "a", updated: String = created, status: SendStatus? = null) =
        Message(id, "r", author = author, text = id, created = created, updated = updated, status = status)

    private fun links(text: String) = linkify(text).filterIsInstance<TextPart.Link>()

    // ---- Text (1–14)
    @Test fun t001_textLengthCountsEmojiAsOne() = assertEquals(1, textLength("😀"))
    @Test fun t002_textLengthEmpty() = assertEquals(0, textLength(""))
    @Test fun t003_textLengthZwjSequenceIsCodePoints() = assertEquals(3, textLength("👨‍👩"))
    @Test fun t004_isBlankZeroWidthOnly() = assertTrue(isBlank("\u200B\u200D\uFEFF "))
    @Test fun t005_isBlankNbsp() = assertTrue(isBlank("\u00A0\u3000"))
    @Test fun t006_isBlankRealText() = assertFalse(isBlank(" a "))
    @Test fun t007_nameKeyFoldsWidthAndCase() = assertEquals(nameKey("ann"), nameKey("ＡＮＮ"))
    @Test fun t008_nameKeySharpS() = assertEquals("strasse", nameKey("Straße"))
    @Test fun t009_foldKeyDottedI() = assertEquals("istanbul", foldKey("İstanbul"))
    @Test fun t010_listedNameKeyHashAndSpaces() = assertEquals(listedNameKey("design team", room = true), listedNameKey("##  design\tteam ", room = true))
    @Test fun t011_listedNameKeyKeepsHashForNonRoom() = assertEquals("#a", listedNameKey("#a"))
    @Test fun t012_bareRoomName() = assertEquals("design", bareRoomName("## design"))
    @Test fun t013_siteOfStripsWww() = assertEquals("example.com", siteOf("https://WWW.Example.com/x"))
    @Test fun t014_siteOfGarbage() = assertEquals("", siteOf("not a url at all %%"))

    // ---- matchRange (15–18)
    @Test fun t015_matchRangeFinds() = assertEquals(1..2, matchRange("Bob", "OB"))
    @Test fun t016_matchRangeEmptyQuery() = assertNull(matchRange("Bob", ""))
    @Test fun t017_matchRangeMissing() = assertNull(matchRange("Bob", "x"))
    @Test fun t018_matchRangeQueryWhoseLowercaseGrows() {
        // "İ".lowercase() is two chars: the range must still lie within the text.
        val r = matchRange("ai̇b", "İ")
        if (r != null) assertTrue(r.last < "ai̇b".length && "ai̇b".substring(r.first, r.last + 1).lowercase() == "İ".lowercase())
    }

    // ---- Avatars (19–24)
    @Test fun t019_initialsTwoWords() = assertEquals("AL", initials("ada lovelace"))
    @Test fun t020_initialsBlank() = assertEquals("?", initials("   "))
    @Test fun t021_initialsBracketLabel() = assertEquals("A", initials("Ann (B)"))
    @Test fun t022_initialsLeadingQuote() = assertEquals("B", initials("“Bob”"))
    @Test fun t023_initialsEmojiGrapheme() = assertEquals("👍🏽", initials("👍🏽"))
    @Test fun t024_avatarColorInRangeAndStable() {
        for (id in listOf("", "a", "abcdefghijklmno", "😀😀")) {
            val c = avatarColor(id)
            assertTrue(c in 0 until AVATAR_COLORS)
            assertEquals(c, avatarColor(id))
        }
    }

    // ---- Files (25–40)
    @Test fun t025_isImageUppercase() = assertTrue(isImage("PHOTO.JPG"))
    @Test fun t026_isImageNoExt() = assertFalse(isImage("jpg"))
    @Test fun t027_isVideoMov() = assertTrue(isVideo("clip.MOV"))
    @Test fun t028_isAudioOpus() = assertTrue(isAudio("a.opus"))
    @Test fun t029_showsItselfGif() = assertTrue(showsItself("x.GIF"))
    @Test fun t030_displayNameStripsSuffix() = assertEquals("report.pdf", displayName("report_k3j2h1g0f9.pdf"))
    @Test fun t031_displayNameKeepsShortSuffix() = assertEquals("report_abc.pdf", displayName("report_abc.pdf"))
    @Test fun t032_voiceMessageStored() = assertTrue(isVoiceMessage("voice_message_k3j2h1g0f9.ogg"))
    @Test fun t033_voiceMessageOriginal() = assertTrue(isVoiceMessage("Voice message.m4a"))
    @Test fun t034_notVoiceMessageMp3() = assertFalse(isVoiceMessage("voice message.mp3"))
    @Test fun t035_foreignContent() = assertTrue(isForeignContent("content", "com.other", "chirkle.app"))
    @Test fun t036_ownProviderRefused() = assertFalse(isForeignContent("content", "chirkle.app.files", "chirkle.app"))
    @Test fun t037_fileSchemeRefused() = assertFalse(isForeignContent("file", null, "chirkle.app"))
    @Test fun t038_formatBytes() {
        assertEquals("0 B", formatBytes(0))
        assertEquals("1023 B", formatBytes(1023))
        assertEquals("1 KB", formatBytes(1024))
        assertEquals("20 MB", formatBytes(20L * 1024 * 1024))
        assertEquals("1.5 MB", formatBytes(1024L * 1024 * 3 / 2))
    }
    @Test fun t039_formatBytesNeverSays1024KB() = assertEquals("1 MB", formatBytes(1024L * 1024 - 1))
    @Test fun t040_checkFilesLimits() {
        val r = checkFiles(8, listOf("a" to 1L, "big" to Limits.ATTACHMENT_BYTES + 1, "b" to Limits.ATTACHMENT_BYTES, "c" to 5L), { it.first }, { it.second })
        assertEquals(listOf("a", "b"), r.accepted.map { it.first })
        assertEquals(listOf("big", "c"), r.rejected.map { it.first })
    }

    // ---- Ids (41–42)
    @Test fun t041_newIdShape() = repeat(200) { assertTrue(Regex("[a-z0-9]{15}").matches(newId())) }
    @Test fun t042_newIdUnique() = assertEquals(1000, List(1000) { newId() }.toSet().size)

    // ---- Links (43–58)
    @Test fun t043_plainHttps() = assertEquals("https://example.com/", links("see https://example.com").single().href)
    @Test fun t044_wwwBecomesHttps() = assertEquals("https://www.example.com/", links("www.example.com").single().href)
    @Test fun t045_trailingPeriod() = assertEquals("https://a.com/x", links("go https://a.com/x.").single().text)
    @Test fun t046_parenthesesBalanced() = assertEquals("https://en.wikipedia.org/wiki/A_(b)", links("https://en.wikipedia.org/wiki/A_(b)").single().text)
    @Test fun t047_parenthesesUnbalanced() = assertEquals("https://a.com/x", links("(https://a.com/x)").single().text)
    @Test fun t048_javascriptNotLinked() = assertTrue(links("javascript:alert(1)").isEmpty())
    @Test fun t049_insideWordNotLinked() = assertTrue(links("xhttps://a.com").isEmpty())
    @Test fun t050_emailWwwNotLinked() = assertTrue(links("bob@www.example.com").isEmpty())
    @Test fun t051_twoLinks() = assertEquals(2, links("https://a.com and https://b.com").size)
    @Test fun t052_partsRebuildText() {
        val t = "a https://x.com/(y)), b www.z.org! «https://q.io/»"
        assertEquals(t, linkify(t).joinToString("") { when (it) { is TextPart.Plain -> it.text; is TextPart.Link -> it.text; is TextPart.Mention -> it.text } })
    }
    @Test fun t053_emptyText() = assertTrue(linkify("").isEmpty())
    @Test fun t054_schemeOnly() = assertTrue(links("https://").isEmpty())
    @Test fun t055_angleBracketsEnd() = assertEquals("https://a.com", links("<https://a.com>").single().text)
    @Test fun t056_uppercaseScheme() = assertEquals(1, links("HTTPS://A.COM").size)
    @Test fun t057_trailingEllipsis() = assertEquals("https://a.com", links("https://a.com…").single().text)
    @Test fun t058_nbspEndsLink() = assertEquals("https://a.com", links("https://a.com\u00A0next").single().text)

    // ---- Mentions (59–66)
    @Test fun t059_mentionBasic() = assertEquals(listOf("ann"), mentionedHandles("hi @Ann"))
    @Test fun t060_mentionTooShort() = assertTrue(mentionedHandles("@ab").isEmpty())
    @Test fun t061_mentionInEmail() = assertTrue(mentionedHandles("a@example.com").isEmpty())
    @Test fun t062_mentionDistinct() = assertEquals(listOf("ann"), mentionedHandles("@ann @ANN"))
    @Test fun t063_mentionTooLong() = assertTrue(mentionedHandles("@" + "a".repeat(25)).isEmpty())
    @Test fun t064_mentionTokenTyping() = assertEquals(MentionToken(3, "an"), mentionToken("hi @An", 6))
    @Test fun t065_mentionTokenNone() = assertNull(mentionToken("hi an", 5))
    @Test fun t066_mentionTokenCaretPastEnd() = assertEquals(MentionToken(3, "an"), mentionToken("hi @An", 99))

    // ---- Search (67–73)
    @Test fun t067_searchWordsFoldDistinctMax() = assertEquals(listOf("a", "b", "c", "d", "e"), searchWords("A a b c d e f"))
    @Test fun t068_searchWordsBlank() = assertTrue(searchWords(" \u3000 ").isEmpty())
    @Test fun t069_searchQueryBefore() {
        val q = searchQuery("r", listOf("x", "y"), Cursor("t", "i"))
        assertEquals("older", q.kind)
        assertEquals("x y", q.q)
    }
    @Test fun t070_highlightMarks() = assertEquals(listOf("say ", "Hello", " there"), highlight("say  Hello\nthere", listOf("hello")))
    @Test fun t071_highlightNoWords() = assertEquals(listOf("a b"), highlight(" a\n b ", emptyList()))
    @Test fun t072_highlightUnicodeCase() = assertEquals(listOf("", "Привет", ""), highlight("Привет", listOf("привет")))
    @Test fun t073_highlightLongLeadStartsWithEllipsis() {
        val parts = highlight("x".repeat(100) + " needle", listOf("needle"))
        assertTrue(parts[0].startsWith("…"))
        assertEquals("needle", parts[1])
    }

    // ---- Cursors (74–77)
    @Test fun t074_legacyEscapesPercentAndBackslash() = assertEquals("50\\%\\\\", Pages.latest("r").copy(q = "50%\\").legacy().params["w0"])
    @Test fun t075_legacyOlderFilter() = assertTrue(Pages.older("r", Cursor("c", "i")).legacy().filter.contains("created < {:created}"))
    @Test fun t076_descending() {
        assertTrue(Pages.latest("r").descending); assertFalse(Pages.newer("r", Cursor("c", "i")).descending)
    }
    @Test fun t077_legacyChangedSort() = assertEquals("updated,id", Pages.changedIn("r", "s", Cursor("a", "1"), Cursor("b", "2")).legacy().sort)

    // ---- Time (78–80)
    @Test fun t078_parsePbRoundTrip() = assertEquals("2026-10-10 12:34:56.789Z", toPb(parsePb("2026-10-10 12:34:56.789Z")))
    @Test fun t079_parsePbBad() = assertEquals(Long.MIN_VALUE, parsePb("yesterday"))
    @Test fun t080_parsePbEmpty() = assertEquals(Long.MIN_VALUE, parsePb(""))

    // ---- Window (81–90)
    @Test fun t081_mergeDedupesKeepingNewest() {
        val w = MessageWindow(listOf(msg("a", updated = "1"))).merge(listOf(msg("a", updated = "2")))
        assertEquals("2", w.items.single().updated)
    }
    @Test fun t082_serverCopyReplacesOptimistic() {
        val w = MessageWindow(listOf(msg("a", status = SendStatus.Pending))).merge(listOf(msg("a")))
        assertNull(w.items.single().status)
    }
    @Test fun t083_neverBackToOptimistic() {
        val w = MessageWindow(listOf(msg("a"))).merge(listOf(msg("a", updated = "9", status = SendStatus.Failed)))
        assertNull(w.items.single().status)
    }
    @Test fun t084_mergeEmptySame() { val w = MessageWindow(listOf(msg("a"))); assertSame(w, w.merge(emptyList())) }
    @Test fun t085_trimTop() {
        val w = MessageWindow((1..5).map { msg("m$it", "2026-10-10 12:00:0$it.000Z") })
        val t = w.trim(Side.Top, 3)
        assertEquals(listOf("m1", "m2"), t.dropped); assertTrue(t.win.hasOlder)
    }
    @Test fun t086_applyShortOlderPageReachesStart() {
        val t = MessageWindow(listOf(msg("z")), hasOlder = true).applyPage(listOf(msg("y", "2026-10-10 11:00:00.000Z")), PageKind.Older)
        assertFalse(t.win.hasOlder); assertEquals(listOf("y", "z"), t.win.items.map { it.id })
    }
    @Test fun t087_startsGroupGap() {
        assertFalse(startsGroup(msg("a", "2026-10-10 12:00:00.000Z"), msg("b", "2026-10-10 12:05:00.000Z")))
        assertTrue(startsGroup(msg("a", "2026-10-10 12:00:00.000Z"), msg("b", "2026-10-10 12:05:00.001Z")))
    }
    @Test fun t088_startsGroupUnreadableDatesNoOverflow() {
        // An unreadable date on either side must not be taken for a gap of billions of years one way and not the other.
        assertEquals(startsGroup(msg("a", ""), msg("b")), startsGroup(msg("a"), msg("b", "")))
    }
    @Test fun t089_lastOwnEditableSkipsForwardsAndPending() {
        val w = MessageWindow(listOf(msg("a", "1", "me"), msg("b", "2", "me").copy(forwardedFrom = "x"), msg("c", "3", "me", status = SendStatus.Pending)))
        assertEquals("a", w.lastOwnEditable("me")?.id)
    }
    @Test fun t090_quoteText() {
        assertEquals("Message deleted", quoteText("x", true, 0))
        assertEquals("a b", quoteText(" a\n\nb ", false, 0))
        assertEquals("Attachment", quoteText(" ", false, 1))
        assertEquals("3 attachments", quoteText("", false, 3))
    }

    // ---- forwardHeader / onlyEmoji (91–93)
    @Test fun t091_forwardHeaderCrLf() = assertEquals("↪ Forwarded from Bob" to "hi", forwardHeader("↪ Forwarded from Bob\r\nhi"))
    @Test fun t092_onlyEmojiCases() {
        assertTrue(onlyEmoji("😀 👍🏽")); assertTrue(onlyEmoji("🇫🇷")); assertFalse(onlyEmoji("😀a")); assertFalse(onlyEmoji(" ")); assertFalse(onlyEmoji("123"))
    }
    @Test fun t093_reactionsRoundTrip() {
        val l = setReaction(emptyList(), "👍", "me", true)
        assertEquals(listOf(Reaction("👍", listOf("me"))), l)
        assertTrue(setReaction(l, "👍", "me", false).isEmpty())
    }

    // ---- Servers (94–96)
    @Test fun t094_serverAddressRoomLink() = assertEquals("https://chat.example.org", serverAddress(" chat.example.org/r/abc?x=1#y ", false))
    @Test fun t095_serverAddressHttpRefused() {
        try { serverAddress("http://a.org", false); fail() } catch (e: ServerProblem) { assertEquals(Strings.USE_AN_HTTPS_ADDRESS, e.message) }
    }
    @Test fun t096_pathOnServerSubpathAndPort() {
        assertEquals(listOf("r", "x"), pathOnServer("https://a.org/chat", "http://a.org:80/chat/r/x"))
        assertNull(pathOnServer("https://a.org/chat", "https://a.org/chatter/r/x"))
        assertNull(pathOnServer("https://a.org", "https://a.org:8443/r/x"))
    }

    // ---- Rooms (97–100)
    @Test fun t097_savedMessagesTitle() = assertEquals(Strings.SAVED_MESSAGES, Room("d", kind = "dm", members = listOf("me")).title("me"))
    @Test fun t098_canPostAndPin() {
        val r = Room("r", createdBy = "o", posting = Posting.Selected, writers = listOf("w"), pins = listOf(Pin("m1")))
        assertTrue(r.canPost("o")); assertTrue(r.canPost("w")); assertFalse(r.canPost("x")); assertFalse(r.canPost(null))
        assertTrue(r.isPinned("m1")); assertFalse(r.copy(archived = true).canPin(User("o")))
        assertFalse(r.copy(shared = Shared(home = "b.org")).canManage(User("m", moderator = true)))
    }
    @Test fun t099_roomSectionsAndTaken() {
        val rooms = listOf(Room("1", "Beta"), Room("2", "alpha"), Room("3", "gamma", archived = true), Room("4", "h"), Room("d", kind = "dm", createdBy = "x"))
        val s = roomSections(rooms, setOf("4", "3"), "me", null, mapOf("1" to 2))
        assertEquals(listOf("1", "2"), s.rooms.map { it.id }); assertEquals(listOf("3"), s.archived.map { it.id }); assertEquals(listOf("4"), s.hidden.map { it.id }); assertTrue(s.dms.isEmpty())
        assertEquals("2", takenRoom(rooms, "#ALPHA")?.id); assertNull(takenRoom(rooms, "###"))
    }
    @Test fun t100_jumpAndGroupsAndPill() {
        assertEquals(1, jumpScore("Design", "des")); assertEquals(2, jumpScore("team design", "des")); assertEquals(4, jumpScore("design", "dsn")); assertEquals(-1, jumpScore("abc", "x"))
        val g = moveRoom(listOf(RoomGroup("g1", rooms = listOf("a", "b")), RoomGroup("g2")), "a", "g2")
        assertEquals(listOf("b"), g[0].rooms); assertEquals(listOf("a"), g[1].rooms)
        assertTrue(isAddress("ann@b.example")); assertFalse(isAddress("ann@local")); assertFalse(isAddress("@b.example"))
        val u = { id: String -> User(id, id) }
        val items = listOf("p", "q", "me", "q", "r", "s").mapIndexed { i, a -> msg("m$i", author = a).copy(expand = MessageExpand(author = u(a))) }
        assertEquals(listOf("q", "r", "s"), pillFaces(items, "m0", "me").map { it.id })
        assertEquals(listOf("q", "r", "s"), pillFaces(items, "gone", "me").map { it.id })
        assertEquals(Room("d", kind = "dm", members = listOf("me", "o"), expand = RoomExpand(listOf(User("o", "Olga")))).title("me"), "Olga")
    }
}
