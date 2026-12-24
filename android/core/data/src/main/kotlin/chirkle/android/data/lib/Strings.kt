package chirkle.android.data.lib

// The text core/data puts on screen (docs/REFACTOR.md item 56): error messages, labels, notes, as the web's
// web/src/strings/lib-*.ts and api.ts. Kotlin, not strings.xml: this layer has no Context, and its functions are plain
// and tested on the JVM. The screens' text is each feature module's res/values/strings.xml.
object Strings {
    const val NOT_LOGGED_IN = "Not logged in."
    const val THE_SERVERS_ANSWER_COULDNT_BE_READ = "The server's answer couldn't be read."
    const val SOMETHING_WENT_WRONG_PLEASE_TRY_AGAIN = "Something went wrong. Please try again."
    const val TOO_MANY_ATTEMPTS_WAIT_A_FEW = "Too many attempts. Wait a few seconds and try again."
    const val CANT_REACH_THE_SERVER_CHECK_YOUR = "Can't reach the server. Check your connection."
    const val SYMBOLS = "Symbols"
    const val OBJECTS = "Objects"
    const val TRAVEL = "Travel"
    const val ACTIVITIES = "Activities"
    const val FOOD = "Food"
    const val NATURE = "Nature"
    const val PEOPLE = "People"
    const val SMILEYS = "Smileys"
    fun atMostFilesPerMessage(max: Any) = "at most $max files per message"
    fun largerThan(size: Any) = "larger than $size"
    const val ARCHIVED = "Archived"
    const val HIDDEN = "Hidden"
    const val COLLECTION = "Collection"
    const val UNKNOWN = "Unknown"
    const val SAVED_MESSAGES = "Saved messages"
    /**
     * A recorded voice message's file name, before its extension (DESIGN.md §48), as the web's VOICE_MESSAGE names it.
     * The clients know a voice message by it (isVoiceMessage), so it isn't translated.
     */
    const val VOICE_MESSAGE_FILE = "Voice message"
    /** The last two of a list of names: "Ada and Bob" (the others before, comma-separated). */
    fun and(first: Any, last: Any) = "$first and $last"
    /** The people reacted with no name known: after names, "and 2 others"; alone, "3 people". */
    fun others(n: Int) = "$n ${if (n == 1) "other" else "others"}"
    fun people(n: Int) = "$n ${if (n == 1) "person" else "people"}"
    const val YOU = "You"
    fun doesntTakeDirectMessages(name: Any) = "$name doesn't take direct messages."
    const val YOUVE_TURNED_OFF_DIRECT_MESSAGES = "You've turned off direct messages."
    fun sharedWith(hosts: Any, down: Any) = "Shared with $hosts$down"
    fun cantBeReachedRightNow(home: Any) = " · $home can't be reached right now"
    const val EVERYONE_WITH_AN_ACCOUNT_CAN_READ = "Everyone with an account can read and post."
    const val ONLY_THE_PEOPLE_YOU_ADD_CAN = "Only the people you add can read and post."
    const val ANYONE_CAN_READ_IT = "Anyone can read it, even without an account. Everyone with an account can post."
    const val OPEN_AIR = "Open Air"
    const val PUBLIC = "Public"
    const val PRIVATE = "Private"
    const val USE_AN_HTTPS_ADDRESS = "Use an https:// address."
    const val THAT_ISNT_A_WEB_ADDRESS = "That isn't a web address."
    const val ENTER_YOUR_SERVERS_ADDRESS = "Enter your server's address."
    fun attachments(files: Any) = "$files attachments"
    const val ATTACHMENT = "Attachment"
    const val MESSAGE_DELETED = "Message deleted"
    const val SOMETHING_WENT_WRONG = "Something went wrong."
    const val THAT_ADDRESS_ISNT_A_CHAT_SERVER = "That address isn't a chat server."
    const val CANT_REACH_THAT_SERVER_CHECK_THE = "Can't reach that server. Check the address and your connection."
    const val DARK = "Dark"
    const val LIGHT = "Light"
    const val SYSTEM = "System"
    const val SMALL = "Small"
    const val MEDIUM = "Medium"
    const val LARGE = "Large"
    const val THAT_MESSAGE_ISNT_IN_THIS_ROOM = "That message isn't in this room. Showing the latest messages instead."
    const val COULDNT_LOAD_THE_LATEST = "Couldn't load the latest messages. Check your connection."
    const val COULDNT_LOAD_THAT_MESSAGE_CHECK_YOUR = "Couldn't load that message. Check your connection."
    const val THAT_MESSAGE_ISNT_AVAILABLE_ANY_MORE = "That message isn't available any more."
}
