using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Miya.Desktop;

internal sealed record Poste(string Jeton, string? Magasin, [property:JsonPropertyName("robot_id")] string? RobotId, string? Nom = null);

internal static class Jumelage
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly HttpClient Http = new(new HttpClientHandler { AllowAutoRedirect = false })
        { BaseAddress = Program.Site, Timeout = TimeSpan.FromSeconds(12) };
    private static readonly string Disque = Path.Combine(Program.Racine, "Desktop", "poste.bin");
    private static readonly string Ancien = Path.Combine(Program.Racine, "config.json");

    internal static Poste? Charger()
    {
        try
        {
            if (!File.Exists(Disque)) return null;
            var octets = ProtectedData.Unprotect(File.ReadAllBytes(Disque), null, DataProtectionScope.CurrentUser);
            try { return JsonSerializer.Deserialize<Poste>(octets, Json); }
            finally { CryptographicOperations.ZeroMemory(octets); }
        }
        catch (Exception e) when (e is IOException or CryptographicException or JsonException or UnauthorizedAccessException) { return null; }
    }

    internal static Poste? ChargerAncien()
    {
        try
        {
            if (!File.Exists(Ancien)) return null;
            using var config = JsonDocument.Parse(File.ReadAllText(Ancien).TrimStart('\uFEFF'));
            var root = config.RootElement;
            if (!root.TryGetProperty("app", out var app) || !Uri.TryCreate(app.GetString(), UriKind.Absolute, out var url)
                || !Program.MemeOrigine(url) || !root.TryGetProperty("jeton", out var valeur)) return null;
            var token = valeur.GetString();
            return string.IsNullOrWhiteSpace(token) ? null : new Poste(token, null, null, Environment.MachineName);
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return null; }
    }

    internal static void Sauvegarder(Poste poste)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Disque)!);
        var octets = JsonSerializer.SerializeToUtf8Bytes(poste, Json);
        try { FichierAtomique.Ecrire(Disque, ProtectedData.Protect(octets, null, DataProtectionScope.CurrentUser)); }
        finally { CryptographicOperations.ZeroMemory(octets); }
    }

    internal static void Effacer() => File.Delete(Disque);
    internal static Uri Approbation(string verifier, string nom)
    {
        var preuve = Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(verifier))).ToLowerInvariant();
        return new Uri(Program.Site, "espace/robot/desktop?preuve=" + preuve + "&nom=" + Uri.EscapeDataString(nom));
    }

    internal static async Task<Poste?> ReprendreAsync(string verifier, CancellationToken annulation)
    {
        using var r = await Http.PostAsJsonAsync("api/robot/desktop", new { verifier }, annulation);
        if (r.StatusCode == HttpStatusCode.NoContent) return null;
        r.EnsureSuccessStatusCode();
        return await r.Content.ReadFromJsonAsync<Poste>(Json, annulation) ?? throw new InvalidOperationException("Réponse Miya vide.");
    }

    internal static async Task<Poste> RecupererAsync(string code, string nom)
    {
        using var r = await Http.PostAsJsonAsync("api/robot/jumeler", new { code, nom });
        if (!r.IsSuccessStatusCode) throw new InvalidOperationException("Code refusé ou expiré.");
        return await r.Content.ReadFromJsonAsync<Poste>(Json) ?? throw new InvalidOperationException("Réponse Miya vide.");
    }

    internal static async Task<Poste> EtatAsync(Poste poste, string? nom = null, bool revoquer = false)
    {
        using var demande = new HttpRequestMessage(HttpMethod.Post, "api/robot/desktop/poste") {
            Content = JsonContent.Create(new { nom, revoquer })
        };
        demande.Headers.Authorization = new AuthenticationHeaderValue("Bearer", poste.Jeton);
        using var r = await Http.SendAsync(demande);
        if (r.StatusCode == HttpStatusCode.Unauthorized && revoquer) return poste;
        if (!r.IsSuccessStatusCode) throw new InvalidOperationException("Ce poste n’est pas reconnu par Miya ou la connexion est indisponible.");
        if (revoquer) return poste;
        var info = await r.Content.ReadFromJsonAsync<Identite>(Json) ?? throw new InvalidOperationException("Réponse Miya vide.");
        return poste with { Magasin = info.Magasin, Nom = info.Nom, RobotId = info.RobotId };
    }

    private sealed record Identite(string Magasin, string Nom, [property:JsonPropertyName("robot_id")] string RobotId);
}

internal static class FichierAtomique
{
    internal static void Ecrire(string fichier, byte[] donnees)
    {
        var temporaire = fichier + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllBytes(temporaire, donnees);
            File.Move(temporaire, fichier, true);
        }
        finally { File.Delete(temporaire); }
    }
}
