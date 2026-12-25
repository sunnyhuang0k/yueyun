package fr.kal.yueyun

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.DocumentsContract
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException

/** Text files the user explicitly opens or saves through Android's picker. */
object UserFiles {
  // Some document providers append .txt for a text MIME type.
  private const val MIME = "application/octet-stream"
  private const val MAX_BYTES = 1024 * 1024

  /** Start in the phone's Download folder instead of an often-empty Recent view. */
  private val DOWNLOAD_FOLDER: Uri = DocumentsContract.buildDocumentUri(
    "com.android.externalstorage.documents",
    "primary:${Environment.DIRECTORY_DOWNLOADS}",
  )

  fun createIntent(name: String): Intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
    .addCategory(Intent.CATEGORY_OPENABLE)
    .setType(MIME)
    .putExtra(Intent.EXTRA_TITLE, name)
    .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DOWNLOAD_FOLDER)

  fun openIntent(): Intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
    .addCategory(Intent.CATEGORY_OPENABLE)
    .setType("*/*")
    .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DOWNLOAD_FOLDER)

  /** Write, read back and compare.  A partial or changed file is removed. */
  fun write(context: Context, target: Uri, text: String) {
    val bytes = text.toByteArray(Charsets.UTF_8)
    try {
      val output = context.contentResolver.openOutputStream(target, "wt")
        ?: throw IOException("cannot write the file")
      output.use { it.write(bytes) }
      val written = context.contentResolver.openInputStream(target)?.use { it.readBytes() }
      if (written == null || !written.contentEquals(bytes)) {
        throw IOException("the file was not written completely (${written?.size ?: 0} of ${bytes.size} bytes)")
      }
    } catch (error: Exception) {
      try {
        DocumentsContract.deleteDocument(context.contentResolver, target)
      } catch (cleanup: Exception) {
        error.addSuppressed(cleanup)
      }
      throw error
    }
  }

  /** Read a small UTF-8 file; empty means it cannot be one of ours. */
  fun read(context: Context, source: Uri): String {
    val input = context.contentResolver.openInputStream(source)
      ?: throw IOException("cannot read the file")
    val bytes = ByteArrayOutputStream()
    input.use {
      val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
      while (true) {
        val count = it.read(buffer)
        if (count < 0) break
        bytes.write(buffer, 0, count)
        if (bytes.size() > MAX_BYTES) return ""
      }
    }
    return try {
      Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes.toByteArray())).toString()
    } catch (_: CharacterCodingException) {
      ""
    }
  }
}
