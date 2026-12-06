using System.Net;
using System.Net.Http.Json;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Miya.Desktop;

internal sealed record VersionPubliee(string Version, string Url, string Sha256);

internal static class MisesAJour
{
    private sealed record Enveloppe(string Donnees, string Signature);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly HttpClient Http = new(new HttpClientHandler { AllowAutoRedirect = false })
        { BaseAddress = Program.Site, Timeout = TimeSpan.FromSeconds(30) };
    private const long PoidsMax = 512 * 1024 * 1024;
    internal static Version Locale => Assembly.GetExecutingAssembly().GetName().Version ?? new Version(0, 0);
    internal static bool Configurees => !string.IsNullOrEmpty(Program.Meta("MiyaReleaseKey"));

    internal static async Task<VersionPubliee?> Verifier()
    {
        var cle = Program.Meta("MiyaReleaseKey");
        if (string.IsNullOrWhiteSpace(cle))
            throw new InvalidOperationException("Les mises à jour signées ne sont pas configurées dans cette édition.");
        using var r = await Http.GetAsync("desktop/releases/windows-x64.json");
        if (r.StatusCode == HttpStatusCode.NotFound) return null;
        r.EnsureSuccessStatusCode();
        var enveloppe = await r.Content.ReadFromJsonAsync<Enveloppe>(Json) ?? throw new InvalidOperationException("Publication invalide.");
        var donnees = Convert.FromBase64String(enveloppe.Donnees);
        using var rsa = RSA.Create();
        rsa.ImportSubjectPublicKeyInfo(Convert.FromBase64String(cle), out _);
        if (!rsa.VerifyData(donnees, Convert.FromBase64String(enveloppe.Signature), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1))
            throw new CryptographicException("La signature de la publication est invalide.");
        var p = JsonSerializer.Deserialize<VersionPubliee>(donnees, Json);
        if (p is null || !Version.TryParse(p.Version, out var candidat)
            || !Uri.TryCreate(p.Url, UriKind.Absolute, out var url) || !Program.MemeOrigine(url)
            || !url.AbsolutePath.StartsWith("/desktop/releases/", StringComparison.Ordinal) || url.Query.Length != 0
            || !url.AbsolutePath.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
            || p.Sha256.Length != 64 || !p.Sha256.All(Uri.IsHexDigit))
            throw new InvalidOperationException("Publication invalide.");
        return candidat > Locale ? p : null;
    }

    internal static async Task<string> Telecharger(VersionPubliee p)
    {
        var catalogue = Path.Combine(Program.Racine, "Desktop", "mises-a-jour");
        Directory.CreateDirectory(catalogue);
        var fichier = Path.Combine(catalogue, "MiyaDesktop-" + p.Version + ".exe");
        var temporaire = fichier + "." + Guid.NewGuid().ToString("N") + ".part";
        try
        {
            using var reponse = await Http.GetAsync(p.Url, HttpCompletionOption.ResponseHeadersRead);
            reponse.EnsureSuccessStatusCode();
            if (reponse.Content.Headers.ContentLength > PoidsMax) throw new IOException("Installateur trop volumineux.");
            using var duree = new CancellationTokenSource(TimeSpan.FromMinutes(10));
            await using var source = await reponse.Content.ReadAsStreamAsync(duree.Token);
            using var hachage = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            await using (var cible = new FileStream(temporaire, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                var tampon = new byte[65_536];
                long total = 0;
                int lu;
                while ((lu = await source.ReadAsync(tampon, duree.Token)) != 0)
                {
                    total += lu;
                    if (total > PoidsMax) throw new IOException("Installateur trop volumineux.");
                    hachage.AppendData(tampon, 0, lu);
                    await cible.WriteAsync(tampon.AsMemory(0, lu), duree.Token);
                }
            }
            if (!CryptographicOperations.FixedTimeEquals(hachage.GetHashAndReset(), Convert.FromHexString(p.Sha256)))
                throw new CryptographicException("L’installateur ne correspond pas à la version signée.");
            File.Move(temporaire, fichier, true);
            return fichier;
        }
        finally { File.Delete(temporaire); }
    }
}
