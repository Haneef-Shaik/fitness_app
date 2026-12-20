package expo.modules.fitlogglecredential

import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * MB-1.google: the "Sign in with Google" sheet of the Android Credential Manager, asked for an ID token whose `nonce`
 * claim is exactly the hashed nonce the app passes (Supabase Auth checks it against the raw nonce). It resolves to the
 * ID token, or to null when the member cancels the sheet. Every other failure rejects with a stable code and a fixed
 * message: nothing from the provider's own error text, and no token, ever reaches a log.
 */
class FitlogGoogleCredentialModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FitlogGoogleCredential")

    AsyncFunction("signIn") Coroutine { webClientId: String, hashedNonce: String ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val option = GetSignInWithGoogleOption.Builder(webClientId).setNonce(hashedNonce).build()
      val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
      try {
        val credential = CredentialManager.create(activity).getCredential(activity, request).credential
        if (credential !is CustomCredential ||
          credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
          throw CodedException("ERR_UNEXPECTED_CREDENTIAL", "The sheet returned something other than a Google ID token", null)
        }
        return@Coroutine GoogleIdTokenCredential.createFrom(credential.data).idToken
      } catch (cancelled: GetCredentialCancellationException) {
        return@Coroutine null
      } catch (none: NoCredentialException) {
        throw CodedException("ERR_NO_ACCOUNT", "No Google account is available on this phone", null)
      } catch (setup: GetCredentialProviderConfigurationException) {
        throw CodedException("ERR_PLAY_SERVICES", "Google Play services is missing or too old", null)
      } catch (invalid: GoogleIdTokenParsingException) {
        throw CodedException("ERR_INVALID_TOKEN", "The Google ID token could not be read", null)
      } catch (failure: GetCredentialException) {
        throw CodedException("ERR_CREDENTIAL_MANAGER", "The Google sheet failed: ${failure.type}", null)
      }
    }
  }
}
