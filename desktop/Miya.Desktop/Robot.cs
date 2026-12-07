using System.Diagnostics;
using System.Management;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Miya.Desktop;

internal sealed record EtatRobot(int Pid, string? Ack, string Etat, bool Connecte, string Version, DateTimeOffset VuLe, string? Mission);
internal sealed record ManifesteMoteur(string Version, string Sha256, long Taille, string? Url);

internal sealed class Robot
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };
    private static readonly Regex EmpreinteValide = new("^[0-9a-f]{64}$", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private const long TailleMaxMoteur = 25 * 1024 * 1024;
    private readonly string controle = Path.Combine(Program.Racine, "Desktop", "controle");
    private readonly string dossierMaj = Path.Combine(Program.Racine, "Desktop", "robot-maj");
    private readonly string payload = Path.Combine(AppContext.BaseDirectory, "robot");
    private Process? processus;
    private DateTimeOffset? demarre;
    internal string? VersionMoteurSynchronisee { get; private set; }

    private string CheminMoteurMaj => Path.Combine(dossierMaj, "robot.mjs");
    private string CheminManifesteMaj => Path.Combine(dossierMaj, "robot.json");

    private static string CalculerSha256(byte[] donnees) =>
        Convert.ToHexString(SHA256.HashData(donnees)).ToLowerInvariant();

    private ManifesteMoteur? LireManifesteLocal()
    {
        try
        {
            if (!File.Exists(CheminManifesteMaj) || !File.Exists(CheminMoteurMaj)) return null;
            var m = JsonSerializer.Deserialize<ManifesteMoteur>(File.ReadAllBytes(CheminManifesteMaj), Json);
            if (m is null || string.IsNullOrWhiteSpace(m.Version) || !EmpreinteValide.IsMatch(m.Sha256)) return null;
            var octets = File.ReadAllBytes(CheminMoteurMaj);
            if (octets.Length == 0 || octets.Length > TailleMaxMoteur) return null;
            if (!string.Equals(CalculerSha256(octets), m.Sha256, StringComparison.OrdinalIgnoreCase)) return null;
            VersionMoteurSynchronisee = m.Version;
            return m;
        }
        catch { return null; }
    }

    /// <summary>
    /// Vérifie silencieusement si une nouvelle version du moteur robot.mjs a été publiée sur Miya,
    /// la télécharge et vérifie son empreinte SHA-256 avant de la stocker atomiquement.
    /// Retourne true si une nouvelle version prête à être activée a été téléchargée.
    /// </summary>
    internal async Task<bool> SynchroniserMoteurAsync(CancellationToken annulation = default)
    {
        try
        {
            var uriManifeste = new Uri(Program.Site, "/api/robot/moteur");
            using var rep = await Http.GetAsync(uriManifeste, annulation);
            if (!rep.IsSuccessStatusCode) return false;
            var distant = JsonSerializer.Deserialize<ManifesteMoteur>(await rep.Content.ReadAsByteArrayAsync(annulation), Json);
            if (distant is null || string.IsNullOrWhiteSpace(distant.Version) || !EmpreinteValide.IsMatch(distant.Sha256)) return false;
            if (distant.Taille <= 0 || distant.Taille > TailleMaxMoteur) return false;

            var local = LireManifesteLocal();
            var enCours = Lire()?.Version;
            if (string.Equals(local?.Sha256, distant.Sha256, StringComparison.OrdinalIgnoreCase) &&
                (string.IsNullOrWhiteSpace(enCours) || string.Equals(enCours, distant.Version, StringComparison.OrdinalIgnoreCase)))
                return false;
            if (string.Equals(local?.Sha256, distant.Sha256, StringComparison.OrdinalIgnoreCase))
                return !string.Equals(enCours, distant.Version, StringComparison.OrdinalIgnoreCase);

            var cheminRelatif = string.IsNullOrWhiteSpace(distant.Url) ? "/robot/robot.mjs" : distant.Url;
            var uriScript = new Uri(Program.Site, cheminRelatif);
            if (!string.Equals(uriScript.Authority, Program.Site.Authority, StringComparison.OrdinalIgnoreCase) ||
                !string.Equals(uriScript.Scheme, Program.Site.Scheme, StringComparison.OrdinalIgnoreCase))
                return false;

            var octets = await Http.GetByteArrayAsync(uriScript, annulation);
            if (octets.Length == 0 || octets.Length > TailleMaxMoteur) return false;
            if (!string.Equals(CalculerSha256(octets), distant.Sha256, StringComparison.OrdinalIgnoreCase)) return false;

            Directory.CreateDirectory(dossierMaj);
            FichierAtomique.Ecrire(CheminMoteurMaj, octets);
            FichierAtomique.Ecrire(CheminManifesteMaj, JsonSerializer.SerializeToUtf8Bytes(distant, Json));
            VersionMoteurSynchronisee = distant.Version;
            return !string.Equals(enCours, distant.Version, StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            // Hors-ligne ou erreur passagère : on conserve le moteur déjà validé sans bloquer le poste.
            return false;
        }
    }
    internal bool Actif
    {
        get
        {
            if (processus is { HasExited:false }) return true;
            return Lire() is { } e && EstNotreProcessus(e.Pid);
        }
    }

    internal EtatRobot? Lire()
    {
        try
        {
            var fichier = Path.Combine(controle, "state.json");
            if (!File.Exists(fichier) || new FileInfo(fichier).Length > 4096) return null;
            using var flux = new FileStream(fichier, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var etat = JsonSerializer.Deserialize<EtatRobot>(flux, Json);
            if (demarre is { } date && etat?.VuLe < date.AddSeconds(-1)) return null;
            return etat;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { return null; }
    }

    internal bool RepriseAControler => !Actif && Lire() is { Etat: "occupe" };
    private bool EstNotreProcessus(int pid)
    {
        try
        {
            using var p = Process.GetProcessById(pid);
            return string.Equals(p.MainModule?.FileName, Path.Combine(payload, "node.exe"), StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception e) when (e is ArgumentException or System.ComponentModel.Win32Exception or InvalidOperationException) { return false; }
    }

    private static bool AncienRobotActif()
    {
        using var requete = new ManagementObjectSearcher("SELECT CommandLine, ExecutablePath FROM Win32_Process WHERE Name = 'node.exe' OR Name = 'cmd.exe' OR Name = 'powershell.exe'");
        using var processus = requete.Get();
        var node = Path.Combine(Program.Racine, "node", "node.exe");
        var lanceur = Path.Combine(Program.Racine, "lancer-robot.cmd");
        foreach (ManagementObject p in processus)
        {
            using (p)
            {
                if (string.Equals(p["ExecutablePath"] as string, node, StringComparison.OrdinalIgnoreCase)) return true;
                var commande = p["CommandLine"] as string;
                if (commande?.Contains(lanceur, StringComparison.OrdinalIgnoreCase) == true) return true;
            }
        }
        return false;
    }

    internal static string RaccourciAncien => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), "Robot Miya.lnk");

    internal static void DesactiverAncienLanceur()
    {
        if (AncienRobotActif()) throw new InvalidOperationException("Fermez le lanceur du robot historique entre deux missions, puis réessayez.");
        if (File.Exists(RaccourciAncien)) File.Move(RaccourciAncien, RaccourciAncien + ".avant-desktop");
    }

    internal void Demarrer(Poste? poste)
    {
        if (poste is null) throw new InvalidOperationException("Connectez ce poste à votre magasin.");
        if (Actif) return;
        if (File.Exists(RaccourciAncien) || AncienRobotActif())
            throw new InvalidOperationException("Désactivez d’abord le lanceur historique avec « Migrer le robot installé ».");
        var node = Path.Combine(payload, "node.exe");
        var majValide = LireManifesteLocal();
        var worker = majValide is not null ? CheminMoteurMaj : Path.Combine(payload, "robot.mjs");
        if (!File.Exists(node) || !File.Exists(worker) || !Directory.Exists(Path.Combine(payload, "node_modules", "playwright-core")))
            throw new InvalidOperationException("Le moteur du robot manque. Réinstallez Miya Desktop.");
        Directory.CreateDirectory(controle);
        File.Delete(Path.Combine(controle, "command.json"));
        File.Delete(Path.Combine(controle, "state.json"));
        var lancement = new ProcessStartInfo(node) {
            WorkingDirectory = payload, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
        };
        lancement.ArgumentList.Add(worker);
        // Le navigateur intégré ne reçoit jamais ces variables. Les messages du worker peuvent contenir des données métier.
        lancement.Environment["APP_URL"] = Program.Site.AbsoluteUri.TrimEnd('/');
        lancement.Environment["MIYA_JETON"] = poste.Jeton;
        lancement.Environment["MIYA_DESKTOP_CONTROL"] = controle;
        lancement.Environment["MIYA_DESKTOP_VERSION"] = MisesAJour.Locale.ToString();
        lancement.Environment.Remove("NODE_OPTIONS");
        lancement.Environment.Remove("NODE_PATH");
        lancement.Environment["CHROME_PROFIL"] = Path.Combine(Program.Racine, "chrome-profil");
        demarre = DateTimeOffset.UtcNow;
        processus?.Dispose();
        processus = Process.Start(lancement) ?? throw new InvalidOperationException("Le robot n’a pas démarré.");
        // Opération volontairement non journalisée : ne pas répliquer les sorties contenant des dossiers.
        processus.BeginOutputReadLine();
        processus.BeginErrorReadLine();
    }

    internal async Task CommanderAsync(string action, CancellationToken annulation)
    {
        if (!new[] { "pause", "resume", "stop" }.Contains(action)) throw new ArgumentOutOfRangeException(nameof(action));
        if (!Actif) return;
        var avant = Lire();
        if (avant is null || !EstNotreProcessus(avant.Pid)) throw new InvalidOperationException("Le robot finit de démarrer ou ne répond pas. Aucun arrêt forcé n’a été envoyé.");
        var id = Guid.NewGuid().ToString();
        FichierAtomique.Ecrire(Path.Combine(controle, "command.json"),
            JsonSerializer.SerializeToUtf8Bytes(new { id, pid = avant.Pid, action }, Json));
        while (true)
        {
            await Task.Delay(350, annulation);
            var etat = Lire();
            if (etat?.Ack == id && (action != "stop" || !EstNotreProcessus(avant.Pid))) return;
            if (!EstNotreProcessus(avant.Pid)) throw new InvalidOperationException("Le robot s’est arrêté avant de confirmer l’opération.");
        }
    }
}
