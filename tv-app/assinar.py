"""Assina a casca da TV com os certificados públicos de desenvolvimento da Samsung (W3C Widget Signature)."""
import base64, hashlib, io, subprocess, zipfile
from pathlib import Path
from urllib.parse import quote
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import load_pem_private_key

AQUI = Path(__file__).parent
NS = "http://www.w3.org/2000/09/xmldsig#"
WGT = AQUI.parent / "android/src-tauri/gen/android/app/src/main/assets/jarvis.wgt"


def identidade(nome, senha):
    def p12(*mais):
        return subprocess.run(["openssl", "pkcs12", "-legacy", "-in", AQUI / "cert" / nome, "-passin", "pass:" + senha, *mais], check=True, capture_output=True).stdout
    chave = load_pem_private_key(p12("-nocerts", "-nodes"), None)
    certs = x509.load_pem_x509_certificates(p12("-nokeys"))
    certs.sort(key=lambda c: c.public_key().public_numbers() != chave.public_key().public_numbers())  # o de quem assina vem primeiro
    return chave, certs


def b64(b):
    return base64.b64encode(b).decode()


def linhas(b):
    s = b64(b)
    return "\n".join(s[i:i + 76] for i in range(0, len(s), 76))


def assina(papel, arquivos, quem):
    from cryptography.hazmat.primitives.serialization import Encoding
    chave, certs = quem
    id = {"author": "AuthorSignature", "distributor": "DistributorSignature"}[papel]
    w = "http://www.w3.org/ns/widgets-digsig#"
    prop = lambda nome, dentro: f'<SignatureProperty Id="{nome}" Target="#{id}">{dentro}</SignatureProperty>'
    objeto = ('<Object Id="prop"><SignatureProperties xmlns:dsp="http://www.w3.org/2009/xmldsig-properties">'
              + prop("profile", f'<dsp:Profile URI="{w}profile"></dsp:Profile>') + prop("role", f'<dsp:Role URI="{w}role-{papel}"></dsp:Role>')
              + prop("identifier", "<dsp:Identifier></dsp:Identifier>") + "</SignatureProperties></Object>")
    # Já escrito na forma canônica: só falta o xmlns herdado.
    canonico = objeto.replace("<Object ", f'<Object xmlns="{NS}" ', 1)
    ref = lambda uri, dados, como="": (f'<Reference URI="{uri}">\n{como}<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha512"></DigestMethod>\n'
                                       f"<DigestValue>{b64(hashlib.sha512(dados).digest())}</DigestValue>\n</Reference>\n")
    info = ('<CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></CanonicalizationMethod>\n'
            '<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha512"></SignatureMethod>\n'
            + "".join(ref(quote(n), d) for n, d in arquivos.items())
            + ref("#prop", canonico.encode(), '<Transforms>\n<Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></Transform>\n</Transforms>\n') + "</SignedInfo>")
    valor = chave.sign(f'<SignedInfo xmlns="{NS}">\n{info}'.encode(), padding.PKCS1v15(), hashes.SHA512())
    x = "".join(f"<X509Certificate>\n{linhas(c.public_bytes(Encoding.DER))}\n</X509Certificate>\n" for c in certs)
    return (f'<Signature xmlns="{NS}" Id="{id}">\n<SignedInfo>\n{info}\n<SignatureValue>\n{linhas(valor)}\n</SignatureValue>\n'
            f"<KeyInfo>\n<X509Data>\n{x}</X509Data>\n</KeyInfo>\n{objeto}\n</Signature>\n").encode()


arquivos = {p.name: p.read_bytes() for p in sorted((AQUI / "app").iterdir())}
arquivos["author-signature.xml"] = assina("author", arquivos, identidade("author_test.p12", "author_test"))
arquivos["signature1.xml"] = assina("distributor", arquivos, identidade("tizen-distributor-signer.p12", "tizenpkcs12passfordsigner"))
with zipfile.ZipFile(WGT, "w", zipfile.ZIP_DEFLATED) as z:
    for nome, dados in arquivos.items():
        z.writestr(zipfile.ZipInfo(nome, (2026, 1, 1, 0, 0, 0)), dados, zipfile.ZIP_DEFLATED)
print(WGT, WGT.stat().st_size)
