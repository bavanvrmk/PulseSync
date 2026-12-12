package app.pulsesync.studio;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.Principal;
import java.net.Socket;
import java.security.cert.X509Certificate;
import javax.net.ssl.*;

final class HostIdentity {
    static SSLContext create() throws Exception {
        // Replacing the fixed alias rotates the identity for each host without accumulating keys.
        final String alias = "reeved-current-host";
        KeyPairGenerator gen = KeyPairGenerator.getInstance("EC", "AndroidKeyStore");
        gen.initialize(new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
            .setAlgorithmParameterSpec(new java.security.spec.ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256).build());
        gen.generateKeyPair();
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        final PrivateKey key = (PrivateKey)store.getKey(alias, null);
        final X509Certificate cert = (X509Certificate)store.getCertificate(alias);
        X509KeyManager manager = new X509KeyManager() {
            public String[] getClientAliases(String type, Principal[] issuers) { return null; }
            public String chooseClientAlias(String[] types, Principal[] issuers, Socket socket) { return null; }
            public String[] getServerAliases(String type, Principal[] issuers) { return "EC".equals(type) ? new String[]{alias} : null; }
            public String chooseServerAlias(String type, Principal[] issuers, Socket socket) { return "EC".equals(type) ? alias : null; }
            public X509Certificate[] getCertificateChain(String name) { return alias.equals(name) ? new X509Certificate[]{cert} : null; }
            public PrivateKey getPrivateKey(String name) { return alias.equals(name) ? key : null; }
        };
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(new KeyManager[]{manager}, null, null);
        return tls;
    }
}
