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

    /// <param name="enPause">Redémarrage fait par Miya d'elle-même alors que le poste était en pause : le robot démarre en pause.</param>
    internal void Demarrer(Poste? poste, bool enPause = false)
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
        if (enPause) lancement.Environment["MIYA_DESKTOP_EN_PAUSE"] = "1";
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

    private string EcrireCommande(int pid, string action)
    {
        var id = Guid.NewGuid().ToString();
        FichierAtomique.Ecrire(Path.Combine(controle, "command.json"),
            JsonSerializer.SerializeToUtf8Bytes(new { id, pid, action }, Json));
        return id;
    }

    /// <summary>
    /// « Mettre en pause » ou « Reprendre ». Rend false si le robot n’a pas confirmé dans le délai : la demande reste
    /// posée (pendant une mission, le robot l’applique au prochain geste sûr, ou à la fin de la mission).
    /// </summary>
    internal async Task<bool> CommanderAsync(string action, TimeSpan delai)
    {
        if (action is not ("pause" or "resume")) throw new ArgumentOutOfRangeException(nameof(action));
        if (!Actif) return true;
        var avant = Lire();
        if (avant is null || !EstNotreProcessus(avant.Pid)) throw new InvalidOperationException("Le robot ne répond pas pour le moment. Réessayez dans quelques secondes.");
        var id = EcrireCommande(avant.Pid, action);
        var limite = DateTimeOffset.UtcNow + delai;
        while (DateTimeOffset.UtcNow < limite)
        {
            await Task.Delay(350);
            if (Lire()?.Ack == id) return true;
            if (!EstNotreProcessus(avant.Pid)) throw new InvalidOperationException("Le robot s’est arrêté. Cliquez sur « Démarrer » pour le relancer.");
        }
        return false;
    }

    /// <summary>Le robot vit mais n’a plus écrit son état depuis ce délai (il est bloqué).</summary>
    internal bool Muet(TimeSpan delai)
    {
        if (!Actif) return false;
        var dernier = Lire()?.VuLe ?? demarre ?? DateTimeOffset.UtcNow;
        return dernier < DateTimeOffset.UtcNow - delai;
    }

    /// <summary>
    /// Arrêt du robot (« Redémarrer », « Quitter », « Arrêter », mise à jour). Le robot met sa mission de côté, ferme
    /// son Chrome et confirme. Sans confirmation en 45 s, ou s’il ne répond pas du tout, il est arrêté de force, sans
    /// question : la mission reste de côté et reprendra au prochain démarrage.
    /// </summary>
    internal async Task ArreterAsync()
    {
        if (!Actif) return;
        var avant = Lire();
        // Robot qui démarre ou fichier d’état en cours d’écriture : quelques secondes pour le relire
        for (var essai = 0; essai < 10 && (avant is null || !EstNotreProcessus(avant.Pid)) && Actif; essai++)
        {
            await Task.Delay(500);
            avant = Lire();
        }
        if (!Actif) return;
        if (avant is not null && EstNotreProcessus(avant.Pid))
        {
            var id = EcrireCommande(avant.Pid, "stop");
            var limite = DateTimeOffset.UtcNow.AddSeconds(45);
            while (DateTimeOffset.UtcNow < limite)
            {
                await Task.Delay(350);
                if (Actif) continue;
                // Arrêt confirmé : Chrome a déjà été fermé par le robot. Sinon (arrêt sans confirmation), il est fermé ici.
                if (Lire()?.Ack != id) { FermerChromeDuRobot(); OublierEtat(); }
                return;
            }
        }
        ArreterDeForce();
    }

    /// <summary>
    /// Fin forcée du robot de ce poste : son programme (seulement le nôtre, vérifié par EstNotreProcessus) puis les
    /// Chrome ouverts avec le profil du robot. L’arrêt venant de Miya, aucune question « mission à vérifier » ne suit.
    /// </summary>
    private void ArreterDeForce()
    {
        var pids = new HashSet<int>();
        try { if (processus is { HasExited: false } p) pids.Add(p.Id); }
        catch (InvalidOperationException) { }
        if (Lire() is { } etat) pids.Add(etat.Pid);
        foreach (var pid in pids.Where(EstNotreProcessus))
        {
            try
            {
                using var p = Process.GetProcessById(pid);
                p.Kill(entireProcessTree: true);
                p.WaitForExit(10_000);
            }
            catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException) { }
        }
        FermerChromeDuRobot();
        if (Actif) throw new InvalidOperationException("Le robot ne s’est pas arrêté. Redémarrez l’ordinateur ou contactez-nous.");
        OublierEtat();
    }

    /// <summary>Arrêt demandé par Miya : l’état « mission en cours » laissé par le robot ne vaut pas « mission à vérifier ».</summary>
    private void OublierEtat()
    {
        try { File.Delete(Path.Combine(controle, "state.json")); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    /// <summary>Ferme les Chrome lancés avec le profil du robot (jamais le Chrome personnel de l’opticien).</summary>
    private static void FermerChromeDuRobot()
    {
        var profil = Path.Combine(Program.Racine, "chrome-profil");
        var pids = new List<int>();
        try
        {
            using var requete = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = 'chrome.exe'");
            using var resultats = requete.Get();
            foreach (ManagementObject p in resultats)
            {
                using (p)
                {
                    if (p["ProcessId"] is uint pid && LigneDuProfil(p["CommandLine"] as string, profil)) pids.Add((int)pid);
                }
            }
        }
        catch (Exception e) when (e is ManagementException or System.Runtime.InteropServices.COMException or UnauthorizedAccessException) { return; }
        foreach (var pid in pids)
        {
            try
            {
                using var p = Process.GetProcessById(pid);
                p.Kill();
                p.WaitForExit(5_000);
            }
            catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException) { }
        }
    }

    /// <summary>
    /// Vrai si la ligne de commande ouvre Chrome avec ce profil : « --user-data-dir=…\chrome-profil », guillemets
    /// autour de l’option ou du chemin acceptés, mais pas un autre dossier qui commencerait pareil (« chrome-profil-2 »).
    /// </summary>
    internal static bool LigneDuProfil(string? ligne, string profil)
    {
        if (string.IsNullOrEmpty(ligne)) return false;
        var chemin = profil.TrimEnd('\\', '/');
        foreach (var cible in new[] { "--user-data-dir=" + chemin, "--user-data-dir=\"" + chemin })
        {
            for (var i = ligne.IndexOf(cible, StringComparison.OrdinalIgnoreCase); i >= 0;
                 i = ligne.IndexOf(cible, i + 1, StringComparison.OrdinalIgnoreCase))
            {
                var fin = i + cible.Length;
                if (fin == ligne.Length || ligne[fin] is '"' or ' ' or '\\' or '/') return true;
            }
        }
        return false;
    }
}
