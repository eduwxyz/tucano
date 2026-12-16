package sh.tucano.android.app

import sh.tucano.core.JSON

// Short ways to write the params of a call: `mapOf("id" to js(id), "on" to js(true))`.

fun js(s: String): JSON = JSON.String(s)
fun js(b: Boolean): JSON = JSON.Bool(b)
fun js(n: Double): JSON = JSON.Number(n)
fun js(n: Int): JSON = JSON.Number(n.toDouble())
fun js(n: Long): JSON = JSON.Number(n.toDouble())
fun jsObj(m: Map<String, JSON>): JSON = JSON.Object(m)
fun jsArr(l: List<JSON>): JSON = JSON.Array(l)
val jsNull: JSON = JSON.Null

/** The object's fields, when it is one. */
val JSON.obj: Map<String, JSON>? get() = (this as? JSON.Object)?.value
/** The array's items, when it is one. */
val JSON.arr: List<JSON>? get() = (this as? JSON.Array)?.value
/** The number, when it is one. */
val JSON.num: Double? get() = (this as? JSON.Number)?.value
/** The boolean, when it is one. */
val JSON.bool: Boolean? get() = (this as? JSON.Bool)?.value
/** The text, when it is one (not `plain`, which also reads numbers). */
val JSON.str: String? get() = (this as? JSON.String)?.value
