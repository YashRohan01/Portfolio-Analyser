package app.kosh.wealth

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Small secrets, encrypted with a key that the phone's own hardware keeps and never hands out. */
class Vault(context: Context) {
    private val store = context.getSharedPreferences("vault", Context.MODE_PRIVATE)

    fun read(name: String): String? {
        val saved = store.getString(name, null) ?: return null
        return try {
            val bytes = Base64.decode(saved, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(CIPHER)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV_LENGTH))
            String(cipher.doFinal(bytes, IV_LENGTH, bytes.size - IV_LENGTH))
        } catch (_: GeneralSecurityException) {
            null // the phone dropped the key, for example after a reset. The user logs in again
        }
    }

    /** Written to disk before it returns: a renewed login must not be lost when Android closes the app. */
    fun write(name: String, value: String?) {
        val editor = store.edit()
        if (value == null) {
            editor.remove(name)
        } else {
            val cipher = Cipher.getInstance(CIPHER)
            cipher.init(Cipher.ENCRYPT_MODE, key())
            editor.putString(name, Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray()), Base64.NO_WRAP))
        }
        editor.commit()
    }

    /** One at a time: a second key would replace the first, and what that one locked would be lost. */
    private fun key(): SecretKey = synchronized(Vault::class) {
        val keys = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (keys.getKey(KEY, null) as? SecretKey)?.let { return it }
        val purposes = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        val spec = KeyGenParameterSpec.Builder(KEY, purposes)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build()
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).apply { init(spec) }.generateKey()
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val KEY = "kosh"
        const val CIPHER = "AES/GCM/NoPadding"
        const val IV_LENGTH = 12
    }
}
