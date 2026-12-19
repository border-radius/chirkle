// Message text with its links (DESIGN.md §7.6.3): what linkify() finds, opened in Custom Tabs, never in the app.
package chirkle.android.ui

import android.content.Context
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.graphics.Color
import chirkle.android.data.lib.TextPart
import chirkle.android.data.lib.linkify
import chirkle.android.data.lib.splitMentions
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.withAnnotation
import androidx.compose.ui.unit.dp

/** The annotation tag on each "@handle" [linked] makes: "me" for yours, "" for someone else's ([ChipText] draws them). */
const val MENTION = "mention"

/**
 * [text] with its http(s) links as links in [color]; [open] is called with a link's address. Its "@handle"s (DESIGN.md
 * §41) are chips (the message changes, 08): in [color] and semi-bold, yours ([mine], your handle) in [mineColor]; each
 * is marked with a [MENTION] annotation, for [ChipText] to draw the chip behind it.
 */
fun linked(
    text: String,
    color: Color,
    mine: String = "",
    mineColor: Color = color,
    open: (String) -> Unit,
): AnnotatedString =
    buildAnnotatedString {
        val style = TextLinkStyles(SpanStyle(color = color, textDecoration = TextDecoration.Underline))
        for (part in linkify(text)) {
            when (part) {
                is TextPart.Plain -> for (piece in splitMentions(part.text)) {
                    when (piece) {
                        is TextPart.Mention -> {
                            val me = mine.isNotEmpty() && piece.handle == mine
                            withAnnotation(MENTION, if (me) "me" else "") {
                                withStyle(SpanStyle(color = if (me) mineColor else color, fontWeight = FontWeight.SemiBold)) {
                                    append(piece.text)
                                }
                            }
                        }
                        is TextPart.Plain -> append(piece.text)
                        is TextPart.Link -> append(piece.text)
                    }
                }
                is TextPart.Link -> withLink(LinkAnnotation.Clickable(part.href, style) { open(part.href) }) { append(part.text) }
                is TextPart.Mention -> append(part.text)
            }
        }
    }

/**
 * [text] with a rounded chip behind each of its mentions (the web's .mention: [chip], yours [mineChip]), drawn from the
 * text's layout: a span's own background can't have round corners. A mention split over two lines gets a chip on each.
 */
@Composable
fun ChipText(text: AnnotatedString, chip: Color, mineChip: Color, style: TextStyle, modifier: Modifier = Modifier) {
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val mentions = remember(text) { text.getStringAnnotations(MENTION, 0, text.length) }
    val padX = with(LocalDensity.current) { 4.dp.toPx() }
    val radius = with(LocalDensity.current) { 8.dp.toPx() }
    Text(
        text,
        style = style,
        onTextLayout = { layout = it },
        modifier = modifier.then(
            if (mentions.isEmpty()) Modifier else Modifier.drawBehind {
                val l = layout ?: return@drawBehind
                if (l.layoutInput.text != text) return@drawBehind
                for (m in mentions) {
                    val first = l.getLineForOffset(m.start)
                    val last = l.getLineForOffset((m.end - 1).coerceAtLeast(m.start))
                    for (line in first..last) {
                        val from = if (line == first) m.start else l.getLineStart(line)
                        val to = if (line == last) m.end else l.getLineEnd(line, visibleEnd = true)
                        if (to <= from) continue
                        val left = l.getHorizontalPosition(from, usePrimaryDirection = true)
                        val right = l.getHorizontalPosition(to, usePrimaryDirection = true)
                        val top = l.getLineTop(line)
                        val bottom = l.getLineBottom(line)
                        val inset = (bottom - top) * 0.08f
                        drawRoundRect(
                            if (m.item == "me") mineChip else chip,
                            topLeft = Offset(minOf(left, right) - padX, top + inset),
                            size = Size(kotlin.math.abs(right - left) + 2 * padX, bottom - top - 2 * inset),
                            cornerRadius = CornerRadius(radius),
                        )
                    }
                }
            },
        ),
    )
}


/** Open a web address in a Custom Tab (http and https only: that is all linkify() makes links of). */
fun openLink(context: Context, href: String) {
    val uri = Uri.parse(href)
    if (uri.scheme != "https" && uri.scheme != "http") return
    runCatching { CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(context, uri) }
}
