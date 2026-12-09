package org.tormap.util

import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream

/**
 * Fails once more than [limit] bytes were read, so a wrong or manipulated response can not fill the memory or disk.
 */
class LimitedInputStream(delegate: InputStream, private val limit: Long) : FilterInputStream(delegate) {
    private var bytesRead = 0L

    override fun read(): Int {
        val value = super.read()
        if (value >= 0) count(1)
        return value
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        val read = super.read(buffer, offset, length)
        if (read > 0) count(read.toLong())
        return read
    }

    private fun count(bytes: Long) {
        bytesRead += bytes
        if (bytesRead > limit) throw IOException("The response is larger than $limit bytes")
    }
}
