package chirkle.android.data.lib

import kotlinx.coroutines.CancellationException

/**
 * [runCatching] for work that may be cancelled: being cancelled (typed on, the screen gone) isn't a failure to show, so
 * it ends the coroutine as it should instead of going on to say so (QA BUG-321).
 */
inline fun <T> attempt(block: () -> T): Result<T> = runCatching(block).onFailure { if (it is CancellationException) throw it }
