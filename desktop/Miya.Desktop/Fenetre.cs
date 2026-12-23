using System.Drawing;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace Miya.Desktop;

internal sealed class Fenetre : Form
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly Uri CoqueLocale = new("https://miya-desktop.invalid/coque.html");
    private static readonly Uri RobotLocal = new("https://miya-desktop.invalid/robot.html");
    private readonly Robot robot = new();
    private readonly WebView2 web = new() { Dock = DockStyle.Fill };
    private readonly WebView2 coque = new() { Dock = DockStyle.Top, Height = 54 };
    private readonly WebView2 local = new() { Dock = DockStyle.Fill };
    private readonly Panel contenu = new() { Dock = DockStyle.Fill };
    private readonly NotifyIcon zone = new() { Text = "Miya Desktop", Visible = true };
    private readonly System.Windows.Forms.Timer horloge = new() { Interval = 1_000 };
    private readonly System.Windows.Forms.Timer horlogeMoteur = new() { Interval = 10 * 60 * 1_000 };
    private Poste? poste = Jumelage.Charger();
    private bool sortie, action, paire, essaieApresConnexion, vueLocale, modeSombre, lectureTheme, etaitConnecte, moteurMajEnAttente, syncMoteurEnCours;
    private Uri? approbation;
    private VersionPubliee? versionDisponible;
    private string? retour, dernierEtat;
    private bool ancien, chrome, autoDemarrage;
    // Le robot doit tourner (démarré ici ou trouvé en marche) : s'il s'arrête seul ou se bloque, Miya le relance
    private bool robotVoulu;
    /// <summary>
    /// « Mettre en pause » du menu demandé et pas encore levé par « Reprendre » : un redémarrage fait par Miya d'elle-même
    /// (robot planté, mise à jour du moteur) ne doit jamais relancer les missions mises en pause.
    /// </summary>
    private bool pauseVoulue;
    private int constatsPanne;
    private DateTimeOffset prochaineSurveillance;
    private readonly Queue<DateTimeOffset> relancesAuto = new();
    private const string RedemarreMal = "Le robot redémarre mal. Redémarrez l’ordinateur ou contactez-nous.";
    private readonly string? repertoireCaptures;
    // Rouverte par l'installateur après une mise à jour : le robot qui tournait avant repart
    private readonly bool relancerApresMiseAJour;

    internal Fenetre(string? capture = null, EventWaitHandle? afficher = null, EventWaitHandle? fermer = null, bool relancerRobot = false)
    {
        repertoireCaptures = capture;
        relancerApresMiseAJour = relancerRobot;
        if (capture is not null) {
            poste = null;
            zone.Visible = false;
        }
        Text = "Miya Desktop";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application;
        zone.Icon = Icon;
        Width = 1200; Height = 820;
        MinimumSize = new(450, 390);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.None;
        Padding = new(5);
        BackColor = ColorTranslator.FromHtml("#F0EDE7");
        contenu.BackColor = ColorTranslator.FromHtml("#FCFBF8");
        coque.DefaultBackgroundColor = BackColor;
        local.DefaultBackgroundColor = contenu.BackColor;
        contenu.Controls.Add(local);
        contenu.Controls.Add(web);
        Controls.Add(contenu);
        Controls.Add(coque);
        if (capture is null) RelirePoste();
        ChoisirVue(poste is null);
        var menu = new ContextMenuStrip();
        menu.Items.Add("Ouvrir Miya", null, (_, _) => Afficher(false));
        menu.Items.Add("Robot du magasin", null, (_, _) => Afficher(true));
        menu.Items.Add("Mettre en pause", null, async (_, _) => await Executer(MettreEnPause));
        menu.Items.Add("Reprendre", null, async (_, _) => await Executer(Reprendre));
        menu.Items.Add("Redémarrer le robot", null, async (_, _) => await Executer(Redemarrer));
        menu.Items.Add("Quitter Miya", null, async (_, _) => await Executer(Quitter));
        zone.ContextMenuStrip = menu;
        zone.DoubleClick += (_, _) => Afficher(false);
        horloge.Tick += async (_, _) => {
            await SynchroniserTheme();
            Rafraichir();
            await SurveillerRobot();
            if (moteurMajEnAttente && !syncMoteurEnCours && robot.Actif && !PauseOuMission)
                _ = SynchroniserMoteurSilencieuse();
        };
        horlogeMoteur.Tick += async (_, _) => await SynchroniserMoteurSilencieuse();
        if (capture is null) { horloge.Start(); horlogeMoteur.Start(); }
        Shown += async (_, _) => {
            if (repertoireCaptures is { } dossier)
            {
                try { await CapturerRecette(dossier); }
                catch (Exception e) {
                    Environment.ExitCode = 1;
                    try { File.WriteAllText(Path.Combine(dossier, "erreur.txt"), e.GetType().Name); }
                    catch (IOException) { }
                }
                finally { sortie = true; Close(); }
                return;
            }
            robotVoulu = robot.Actif;
            await Executer(InitialiserInterface);
            if (relancerApresMiseAJour) await Executer(RelancerApresMiseAJour);
            _ = ChercherMiseAJourSilencieuse();
            _ = SynchroniserMoteurSilencieuse();
        };
        FormClosing += (_, e) => {
            if (sortie || e.CloseReason == CloseReason.WindowsShutDown || e.CloseReason == CloseReason.TaskManagerClosing) return;
            e.Cancel = true;
            Hide();
        };
        FormClosed += (_, _) => { zone.Dispose(); horloge.Dispose(); horlogeMoteur.Dispose(); };
        if (capture is not null) return;
        // Miya rouverte alors qu'elle l'est déjà (Program.Main) : la fenêtre revient au premier plan
        if (afficher is not null) Ecouter(afficher, RamenerAuPremierPlan);
        // Installateur de mise à jour : Miya se ferme d'elle-même
        if (fermer is not null) Ecouter(fermer, () => _ = FermerPourMiseAJour());
    }

    private void Ecouter(EventWaitHandle signal, Action faire)
    {
        var attente = ThreadPool.RegisterWaitForSingleObject(signal, (_, _) => {
            try { if (IsHandleCreated && !IsDisposed) BeginInvoke(faire); }
            catch (InvalidOperationException) { }
        }, null, Timeout.Infinite, false);
        FormClosed += (_, _) => attente.Unregister(null);
    }

    /// <summary>
    /// L'installateur ferme Miya pour la mettre à jour (il a déjà prévenu l'opticien) : le robot met sa mission de côté
    /// et s'arrête comme pour « Quitter », sans question, puis la fenêtre se ferme.
    /// </summary>
    private async Task FermerPourMiseAJour()
    {
        if (sortie) return;
        for (var i = 0; action && i < 240; i++) await Task.Delay(500);
        if (sortie) return;
        action = true;
        try { await ArreterRobot(); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException
            or System.ComponentModel.Win32Exception or System.Management.ManagementException)
        { /* L'installateur termine lui-même la fermeture */ }
        finally { action = false; }
        sortie = true;
        Close();
    }

    private Task RelancerApresMiseAJour()
    {
        if (poste is null || !chrome || robot.Actif) return Task.CompletedTask;
        robot.Demarrer(poste);
        robotVoulu = true;
        retour = "Miya Desktop est à jour. Le robot a repris son travail.";
        return Task.CompletedTask;
    }

    private void RamenerAuPremierPlan()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        SetForegroundWindow(Handle);
    }

    private async Task InitialiserInterface()
    {
        var profil = Path.Combine(Program.Racine, "Desktop", "Interface");
        var environnement = await CoreWebView2Environment.CreateAsync(userDataFolder: profil);
        await InitialiserVueLocale(coque, CoqueLocale, environnement);
        await InitialiserVueLocale(local, RobotLocal, environnement);
        await InitialiserWeb();
    }

    private async Task InitialiserVueLocale(WebView2 vue, Uri adresse, CoreWebView2Environment environnement)
    {
        await vue.EnsureCoreWebView2Async(environnement);
        var coeur = vue.CoreWebView2;
        coeur.SetVirtualHostNameToFolderMapping(adresse.Host, Path.Combine(AppContext.BaseDirectory, "Interface"),
            CoreWebView2HostResourceAccessKind.Deny);
        coeur.Settings.AreDevToolsEnabled = false;
        coeur.Settings.AreHostObjectsAllowed = false;
        coeur.Settings.AreDefaultContextMenusEnabled = false;
        coeur.Settings.AreBrowserAcceleratorKeysEnabled = false;
        coeur.NavigationStarting += (_, e) => e.Cancel = !string.Equals(e.Uri, adresse.AbsoluteUri, StringComparison.Ordinal);
        coeur.FrameNavigationStarting += (_, e) => e.Cancel = true;
        coeur.NewWindowRequested += (_, e) => e.Handled = true;
        coeur.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        coeur.WebMessageReceived += async (_, e) => {
            if (!string.Equals(e.Source, adresse.AbsoluteUri, StringComparison.Ordinal)) return;
            await TraiterCommande(e.WebMessageAsJson, adresse == CoqueLocale);
        };
        var navigation = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        coeur.NavigationCompleted += (_, e) => {
            if (e.IsSuccess) navigation.TrySetResult();
            else navigation.TrySetException(new InvalidOperationException("Impossible de charger l’interface locale."));
            if (repertoireCaptures is null) { dernierEtat = null; Rafraichir(); }
        };
        coeur.Navigate(adresse.AbsoluteUri);
        await navigation.Task.WaitAsync(TimeSpan.FromSeconds(15));
    }

    private async Task CapturerRecette(string dossier)
    {
        Directory.CreateDirectory(dossier);
        var environnement = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(Path.GetTempPath(), "MiyaCaptures-" + Guid.NewGuid().ToString("N")));
        await InitialiserVueLocale(coque, CoqueLocale, environnement);
        await InitialiserVueLocale(local, RobotLocal, environnement);
        foreach (var (fichier, theme, etat, jumele) in new[] {
            ("01-premiere-utilisation", "light", "arret", false),
            ("02-robot-disponible", "light", "disponible", true),
            ("03-robot-occupe-sombre", "dark", "occupe", true),
        })
        {
            var statut = etat == "disponible" ? "Robot disponible" : etat == "occupe" ? "Mission en cours" : "Robot arrêté";
            var donnees = JsonSerializer.Serialize(new {
                page = "robot", theme, etiquette = jumele ? statut : "Poste non connecté",
                jumele, ancien = !jumele, actif = etat != "arret", etat, statut,
                retour = "Recette visuelle · données fictives", magasin = "Magasin de démonstration",
                nom = "Poste de démonstration", vuLe = "06/12/2026 15:22", versions = "Robot de recette · Desktop de recette",
                mission = etat == "occupe" ? "mission-fictive" : null, prerequis = "",
                miseAJour = "", navigateur = "Google Chrome détecté pour les missions.",
                identifiant = "poste-fictif", demarrageWindows = false,
            }, Json);
            coque.CoreWebView2.PostWebMessageAsJson(donnees);
            local.CoreWebView2.PostWebMessageAsJson(donnees);
            await Task.Delay(350);
            await EcrireCapture(coque, Path.Combine(dossier, fichier + "-coque.png"));
            await EcrireCapture(local, Path.Combine(dossier, fichier + ".png"));
        }
    }

    private static async Task EcrireCapture(WebView2 vue, string fichier)
    {
        await using var sortie = File.Create(fichier);
        await vue.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, sortie);
    }

    private async Task TraiterCommande(string message, bool commandeCoque)
    {
        if (repertoireCaptures is not null || message.Length > 800) return;
        try
        {
            using var json = JsonDocument.Parse(message);
            var d = json.RootElement;
            if (d.ValueKind != JsonValueKind.Object || !d.TryGetProperty("action", out var actionJson) || actionJson.ValueKind != JsonValueKind.String) return;
            var commande = actionJson.GetString();
            d.TryGetProperty("valeur", out var v);
            var valeur = v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
            if (commandeCoque)
            {
                switch (commande)
                {
                    case "web": ChoisirVue(false); break;
                    case "robot": ChoisirVue(true); break;
                    case "reduire": WindowState = FormWindowState.Minimized; break;
                    case "agrandir": WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; break;
                    case "masquer": Hide(); break;
                    case "deplacer": ReleaseCapture(); SendMessage(Handle, 0x00A1, (nint)2, IntPtr.Zero); break;
                }
                return;
            }
            switch (commande)
            {
                case "connecter": await Executer(() => Connecter(valeur)); break;
                case "migrer": await Executer(Migrer); break;
                case "recuperer" when v.ValueKind == JsonValueKind.Array && v.GetArrayLength() == 2 && v[0].ValueKind == JsonValueKind.String && v[1].ValueKind == JsonValueKind.String:
                    await Executer(() => Recuperer(v[0].GetString()!, v[1].GetString()!)); break;
                case "renommer": await Executer(() => Renommer(valeur)); break;
                case "deconnecter": await Executer(Deconnecter); break;
                case "demarrer": await Executer(Demarrer); break;
                case "pause": await Executer(MettreEnPause); break;
                case "resume": await Executer(Reprendre); break;
                case "stop": await Executer(Arreter); break;
                case "restart": await Executer(Redemarrer); break;
                case "tester": await Executer(Tester); break;
                case "mise-a-jour": await Executer(MettreAJour); break;
                case "quitter": await Executer(Quitter); break;
                case "assistance": OuvrirWeb("espace/support"); break;
                case "mission" when robot.Lire()?.Mission is { } mission && Guid.TryParse(mission, out var id):
                    OuvrirWeb($"espace/missions/{id:D}"); break;
                case "demarrage-windows" when v.ValueKind is JsonValueKind.True or JsonValueKind.False:
                    await Executer(() => { ConfigurerDemarrage(v.GetBoolean()); return Task.CompletedTask; }); break;
            }
        }
        catch (JsonException) { }
    }

    private void Afficher(bool afficherRobot)
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        ChoisirVue(afficherRobot);
    }

    private void ChoisirVue(bool afficherRobot)
    {
        vueLocale = afficherRobot;
        web.Visible = !afficherRobot;
        local.Visible = afficherRobot;
        if (afficherRobot) local.BringToFront();
        else web.BringToFront();
        Rafraichir();
    }

    private void OuvrirWeb(string chemin)
    {
        ChoisirVue(false);
        web.CoreWebView2?.Navigate(new Uri(Program.Site, chemin).AbsoluteUri);
    }

    private void RelirePoste()
    {
        ancien = Jumelage.ChargerAncien() is not null || File.Exists(Robot.RaccourciAncien);
        chrome = new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) }
            .Any(racine => File.Exists(Path.Combine(racine, "Google", "Chrome", "Application", "chrome.exe")));
        using var reg = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
        autoDemarrage = reg?.GetValue("Miya Desktop") is string;
    }

    private void ConfigurerDemarrage(bool activer)
    {
        using var reg = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
        if (activer) reg.SetValue("Miya Desktop", "\"" + Application.ExecutablePath + "\"");
        else reg.DeleteValue("Miya Desktop", false);
        autoDemarrage = activer;
    }

    private async Task SynchroniserTheme()
    {
        if (lectureTheme || web.CoreWebView2 is null || web.Source is not { } uri || !Program.MemeOrigine(uri)) return;
        lectureTheme = true;
        try
        {
            var couleur = await web.CoreWebView2.ExecuteScriptAsync("window.matchMedia('(forced-colors: active)').matches ? 'system' : (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))");
            var sombre = couleur == "\"dark\"";
            if (modeSombre != sombre)
            {
                modeSombre = sombre;
                BackColor = ColorTranslator.FromHtml(sombre ? "#171717" : "#F0EDE7");
                contenu.BackColor = ColorTranslator.FromHtml(sombre ? "#212121" : "#FCFBF8");
            }
        }
        catch (InvalidOperationException) { }
        finally { lectureTheme = false; }
    }

    private void Rafraichir()
    {
        var etat = robot.Lire();
        var signal = etat is { } && etat.VuLe > DateTimeOffset.UtcNow.AddSeconds(-20);
        var actif = robot.Actif;
        var connecte = actif && signal && etat is { Connecte: true };
        var cle = !actif ? "arret" : !signal || !connecte ? "hors-ligne" : etat?.Etat ?? "hors-ligne";
        if (cle == "pause" && retour == PauseAuProchainGeste) retour = "Robot en pause. La mission en cours est mise de côté : elle repartira quand vous cliquerez sur « Reprendre ».";
        var statut = cle switch {
            "occupe" => "Mission en cours", "pause" => "Robot en pause", "disponible" => "Robot disponible",
            "arret" => robot.RepriseAControler ? "Mission à vérifier" : "Robot arrêté", _ => "Robot hors ligne",
        };
        var paquet = JsonSerializer.Serialize(new {
            page = vueLocale ? "robot" : "web", theme = modeSombre ? "dark" : "light",
            etiquette = poste is null ? "Poste non connecté" : statut,
            jumele = poste is not null, ancien, actif, etat = cle, statut, retour,
            magasin = poste?.Magasin ?? "À confirmer", nom = poste?.Nom ?? Environment.MachineName,
            vuLe = etat?.VuLe.ToLocalTime().ToString("g") ?? "Aucun signal",
            versions = $"{etat?.Version ?? "Robot non démarré"} · Desktop {MisesAJour.Locale}",
            mission = etat?.Etat == "occupe" ? etat.Mission : null,
            prerequis = !chrome ? "Installez Google Chrome sur cet ordinateur pour utiliser le robot."
                : robot.RepriseAControler ? null : "",
            miseAJour = versionDisponible is { } v ? "Mise à jour signée disponible : " + v.Version : "",
            navigateur = chrome ? "Google Chrome détecté pour les missions." : "Google Chrome n’est pas installé.",
            identifiant = poste?.RobotId, demarrageWindows = autoDemarrage,
        }, Json);
        if (paquet != dernierEtat)
        {
            dernierEtat = paquet;
            coque.CoreWebView2?.PostWebMessageAsJson(paquet);
            local.CoreWebView2?.PostWebMessageAsJson(paquet);
        }
        if (etaitConnecte && !connecte && actif) zone.ShowBalloonTip(3_000, "Miya", "Le robot a perdu sa connexion.", ToolTipIcon.Warning);
        etaitConnecte = connecte;
    }

    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    protected override void WndProc(ref Message message)
    {
        base.WndProc(ref message);
        if (message.Msg != 0x0084 || WindowState != FormWindowState.Normal || message.Result.ToInt32() != 1) return;
        var coord = message.LParam.ToInt64();
        var position = PointToClient(new Point(unchecked((short)coord), unchecked((short)(coord >> 16))));
        var x = position.X < Padding.Left ? -1 : position.X >= ClientSize.Width - Padding.Right ? 1 : 0;
        var y = position.Y < Padding.Top ? -1 : position.Y >= ClientSize.Height - Padding.Bottom ? 1 : 0;
        message.Result = (x, y) switch
        {
            (-1, -1) => 13, (1, -1) => 14, (-1, 1) => 16, (1, 1) => 17,
            (-1, 0) => 10, (1, 0) => 11, (0, -1) => 12, (0, 1) => 15, _ => 1,
        };
    }

    private async Task Executer(Func<Task> commande)
    {
        if (action) return;
        action = true;
        try { await commande(); }
        catch (OperationCanceledException) { Alerter("Miya n’a pas reçu de confirmation à temps. Vérifiez l’état avant de réessayer."); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException or HttpRequestException
            or CryptographicException or System.Management.ManagementException or System.ComponentModel.Win32Exception or WebView2RuntimeNotFoundException
            or System.Text.Json.JsonException or FormatException or ArgumentException)
        {
            Alerter(e is InvalidOperationException ? e.Message : "L’opération n’a pas abouti. Vérifiez votre connexion, les droits du poste et l’installation de Miya.");
        }
        finally { action = false; if (!IsDisposed) Rafraichir(); }
    }

    private static void Alerter(string message) => MessageBox.Show(message, "Miya Desktop", MessageBoxButtons.OK, MessageBoxIcon.Information);
    private static bool Confirmer(string message) => MessageBox.Show(message, "Miya Desktop", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK;
    private async Task InitialiserWeb()
    {
        if (Program.Site.Scheme != "https" || Program.Site.AbsolutePath != "/" || Program.Site.Query.Length > 0
            || Program.Site.UserInfo.Length > 0 || Program.Site.Fragment.Length > 0) throw new InvalidOperationException("Origine Miya invalide.");
        var profil = Path.Combine(Program.Racine, "Desktop", "WebView2");
        var environnement = await CoreWebView2Environment.CreateAsync(userDataFolder: profil);
        await web.EnsureCoreWebView2Async(environnement);
        var coeur = web.CoreWebView2;
        coeur.Settings.AreDevToolsEnabled = false;
        coeur.Settings.AreHostObjectsAllowed = false;
        coeur.Settings.IsWebMessageEnabled = false;
        coeur.Settings.AreDefaultScriptDialogsEnabled = false;
        coeur.NavigationStarting += (_, e) => e.Cancel = !Uri.TryCreate(e.Uri, UriKind.Absolute, out var destination) || !Program.MemeOrigine(destination);
        coeur.FrameNavigationStarting += (_, e) => e.Cancel = !Uri.TryCreate(e.Uri, UriKind.Absolute, out var destination) || !Program.MemeOrigine(destination);
        coeur.NewWindowRequested += (_, e) => {
            e.Handled = true;
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var destination) && Program.MemeOrigine(destination))
                coeur.Navigate(destination.AbsoluteUri);
        };
        coeur.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        coeur.NavigationCompleted += (_, _) => {
            if (!paire || approbation is null || web.Source is not { } uri) return;
            if (uri.AbsolutePath == "/login") essaieApresConnexion = true;
            else if (essaieApresConnexion && uri.AbsolutePath.StartsWith("/espace", StringComparison.Ordinal) && uri.AbsolutePath != approbation.AbsolutePath)
            {
                essaieApresConnexion = false;
                coeur.Navigate(approbation.AbsoluteUri);
            }
        };
        coeur.Navigate(new Uri(Program.Site, "espace").AbsoluteUri);
    }

    private static string NomSaisi(string nom)
    {
        var valeur = nom.Trim();
        return valeur.Length > 0 ? valeur : throw new InvalidOperationException("Indiquez le nom de cet ordinateur.");
    }

    private async Task Connecter(string nom)
    {
        if (poste is not null) throw new InvalidOperationException("Ce poste est déjà connecté. Vous pouvez d’abord le déconnecter.");
        if (web.CoreWebView2 is null) throw new InvalidOperationException("Le navigateur intégré n’est pas encore prêt.");
        var verifier = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        approbation = Jumelage.Approbation(verifier, NomSaisi(nom));
        paire = true;
        essaieApresConnexion = false;
        var preuve = approbation.Query.Split('&')[0].Split('=')[1][..8].ToUpperInvariant();
        Afficher(false);
        Alerter("Dans Miya, connectez-vous au bon magasin et vérifiez le repère " + preuve + " avant d’autoriser cet ordinateur.");
        web.CoreWebView2.Navigate(approbation.AbsoluteUri);
        using var delai = new CancellationTokenSource(TimeSpan.FromMinutes(5));
        try
        {
            while (poste is null)
            {
                await Task.Delay(TimeSpan.FromSeconds(3), delai.Token);
                poste = await Jumelage.ReprendreAsync(verifier, delai.Token);
            }
            Jumelage.Sauvegarder(poste);
            OuvrirWeb("espace");
            retour = "Ordinateur connecté. " + (chrome ? "Miya est prête à travailler." : "Installez Google Chrome pour lancer une mission.");
            Afficher(true);
        }
        finally { paire = false; approbation = null; }
    }

    private async Task Recuperer(string nom, string code)
    {
        if (poste is not null) throw new InvalidOperationException("Ce poste est déjà connecté.");
        poste = await Jumelage.RecupererAsync(code, NomSaisi(nom));
        Jumelage.Sauvegarder(poste);
        retour = "Ordinateur connecté.";
        OuvrirWeb("espace");
        Afficher(true);
    }

    private Task Migrer()
    {
        var ancien = Jumelage.ChargerAncien();
        if (ancien is null && poste is null) throw new InvalidOperationException("Aucun jumelage historique compatible n’a été trouvé.");
        if (!Confirmer("Le raccourci de démarrage de l’ancien robot sera désactivé. Le profil Chrome et la configuration existante sont conservés.")) return Task.CompletedTask;
        Robot.DesactiverAncienLanceur();
        poste ??= ancien;
        Jumelage.Sauvegarder(poste!);
        RelirePoste();
        retour = "Configuration récupérée. Testez la connexion avant de démarrer le robot.";
        return Task.CompletedTask;
    }

    private async Task Tester()
    {
        if (poste is null) throw new InvalidOperationException("Connectez ce poste à votre magasin.");
        poste = await Jumelage.EtatAsync(poste);
        Jumelage.Sauvegarder(poste);
        retour = "Connexion au magasin confirmée." + (chrome ? " Miya est prête à travailler." : " Installez Google Chrome pour lancer une mission.");
    }

    private async Task Renommer(string nom)
    {
        if (poste is null) throw new InvalidOperationException("Connectez ce poste à votre magasin.");
        poste = await Jumelage.EtatAsync(poste, NomSaisi(nom));
        Jumelage.Sauvegarder(poste);
    }

    private async Task Deconnecter()
    {
        if (poste is null) return;
        if (MissionEnCours) throw new InvalidOperationException("Une mission est en cours. Déconnectez cet ordinateur quand elle sera terminée.");
        if (!Confirmer("Déconnecter uniquement cet ordinateur ? Le robot s’arrêtera d’abord.")) return;
        await ArreterRobot();
        await Jumelage.EtatAsync(poste, revoquer: true);
        Jumelage.Effacer();
        poste = null;
        retour = "Cet ordinateur a été déconnecté.";
    }

    private async Task Demarrer()
    {
        await robot.SynchroniserMoteurAsync();
        if (!robot.RepriseAControler || Confirmer("Le robot s’est arrêté pendant une mission. Vérifiez l’état de cette mission dans Miya avant de relancer le poste."))
        {
            moteurMajEnAttente = false;
            pauseVoulue = false;
            robot.Demarrer(poste);
            robotVoulu = true;
        }
    }

    private const string PauseAuProchainGeste = "Miya se met en pause au prochain geste. Ce qu’elle a déjà fait est gardé.";

    /// <summary>
    /// « Mettre en pause » : entre deux missions, le robot se met en pause aussitôt. Pendant une mission, Miya s'arrête
    /// au prochain geste sûr, garde ce qu'elle a fait et met la mission en pause ; elle repartira avec « Reprendre ».
    /// </summary>
    private async Task MettreEnPause()
    {
        if (!robot.Actif) return;
        var occupe = MissionEnCours;
        if (await robot.CommanderAsync("pause", occupe ? TimeSpan.FromSeconds(20) : TimeSpan.FromSeconds(75)))
        {
            pauseVoulue = true;
            retour = occupe ? "Robot en pause. La mission en cours est mise de côté : elle repartira quand vous cliquerez sur « Reprendre »." : null;
        }
        else if (occupe) { pauseVoulue = true; retour = PauseAuProchainGeste; }
        else throw new OperationCanceledException();
    }

    /// <summary>« Reprendre » : relance le robot (démarré s'il était arrêté) et les missions qu'il avait mises en pause.</summary>
    private async Task Reprendre()
    {
        pauseVoulue = false;
        if (!robot.Actif) { await Demarrer(); return; }
        var occupe = MissionEnCours;
        if (await robot.CommanderAsync("resume", occupe ? TimeSpan.FromSeconds(10) : TimeSpan.FromSeconds(75))) retour = null;
        // Pause demandée mais pas encore faite : elle est annulée, la mission continue
        else if (occupe) retour = "Miya continue la mission en cours.";
        else throw new OperationCanceledException();
    }

    private bool MissionEnCours => robot.Actif && robot.Lire()?.Etat == "occupe";

    /// <summary>Mission en cours, ou poste en pause : Miya ne redémarre pas le robot d'elle-même pour une mise à jour.</summary>
    private bool PauseOuMission => pauseVoulue || robot.Lire()?.Etat is "occupe" or "pause";

    /// <summary>
    /// Arrête le robot : il met la mission en cours de côté (elle reprendra au prochain démarrage) ; sans réponse en 45 s,
    /// il est arrêté de force (Robot.ArreterAsync).
    /// </summary>
    private async Task ArreterRobot()
    {
        robotVoulu = false;
        if (!robot.Actif) return;
        retour = MissionEnCours ? "Miya met la mission en cours de côté, puis le robot s’arrête…" : "Le robot s’arrête…";
        Rafraichir();
        try { await robot.ArreterAsync(); }
        finally { retour = null; robotVoulu = robot.Actif; }
    }

    /// <summary>Bouton « Arrêter » de la fenêtre.</summary>
    private async Task Arreter()
    {
        if (MissionEnCours && !Confirmer("Une mission est en cours. Miya la met de côté et la reprendra au prochain démarrage. Arrêter le robot ?")) return;
        await ArreterRobot();
        retour = "Robot arrêté.";
    }

    /// <summary>« Redémarrer le robot » : arrêt (forcé s’il le faut), puis démarrage, sans question puisque c’est Miya qui l’a arrêté.</summary>
    private async Task Redemarrer()
    {
        if (poste is null) throw new InvalidOperationException("Connectez ce poste à votre magasin.");
        await ArreterRobot();
        await robot.SynchroniserMoteurAsync();
        moteurMajEnAttente = false;
        pauseVoulue = false;
        robot.Demarrer(poste);
        robotVoulu = true;
        retour = "Robot redémarré.";
    }

    /// <summary>« Quitter Miya » : le robot s’arrête comme pour un redémarrage (forcé s’il le faut), puis la fenêtre se ferme.</summary>
    private async Task Quitter()
    {
        if (MissionEnCours && !Confirmer("Une mission est en cours. Miya la met de côté et la reprendra au prochain démarrage. Quitter ?")) return;
        await ArreterRobot();
        sortie = true;
        Close();
    }

    /// <summary>
    /// Robot planté : arrêté tout seul sans qu'on le lui demande, ou vivant mais sans signe de vie depuis 2 min. Miya
    /// le redémarre d'elle-même (arrêt forcé s'il le faut), au plus 3 fois par heure ; au-delà, une phrase le dit.
    /// Un arrêt n'est retenu qu'après deux constats à 10 s d'écart (un fichier d'état en cours d'écriture ne suffit pas).
    /// </summary>
    private async Task SurveillerRobot()
    {
        if (!robotVoulu || action || sortie || syncMoteurEnCours || poste is null || repertoireCaptures is not null) return;
        var maintenant = DateTimeOffset.UtcNow;
        if (maintenant < prochaineSurveillance) return;
        prochaineSurveillance = maintenant.AddSeconds(10);
        var arrete = !robot.Actif;
        if (!arrete && !robot.Muet(TimeSpan.FromMinutes(2))) { constatsPanne = 0; return; }
        if (arrete && ++constatsPanne < 2) return;
        constatsPanne = 0;
        while (relancesAuto.Count > 0 && relancesAuto.Peek() < maintenant.AddHours(-1)) relancesAuto.Dequeue();
        if (relancesAuto.Count >= 3) { retour = RedemarreMal; return; }
        relancesAuto.Enqueue(maintenant);
        action = true;
        // Robot en pause avant de planter : il repart en pause, les missions mises en pause attendent « Reprendre »
        var enPause = pauseVoulue || robot.Lire()?.Etat == "pause";
        try
        {
            if (!arrete) await robot.ArreterAsync();
            robot.Demarrer(poste, enPause);
            if (retour == RedemarreMal) retour = null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException
            or System.ComponentModel.Win32Exception or System.Management.ManagementException)
        {
            // Nouvel essai au prochain passage, dans la limite de 3 par heure
            if (relancesAuto.Count >= 3) retour = RedemarreMal;
        }
        finally { action = false; if (!IsDisposed) Rafraichir(); }
    }

    private async Task ChercherMiseAJourSilencieuse()
    {
        if (!MisesAJour.Configurees) return;
        try { versionDisponible = await MisesAJour.Verifier(); }
        catch { /* Une vérification silencieuse ne bloque pas la connexion. */ }
    }

    private async Task SynchroniserMoteurSilencieuse()
    {
        if (syncMoteurEnCours || sortie || poste is null) return;
        syncMoteurEnCours = true;
        try
        {
            var nouvelleVersion = await robot.SynchroniserMoteurAsync();
            if (nouvelleVersion) moteurMajEnAttente = true;
            if (!moteurMajEnAttente || !robot.Actif) return;
            // Ne jamais couper une mission en cours : on redémarre uniquement entre deux missions. Ni un poste en pause :
            // le redémarrage relancerait les missions mises en pause ; la mise à jour attend « Reprendre ».
            if (PauseOuMission) return;
            if (action) return;
            moteurMajEnAttente = false;
            action = true;
            try
            {
                await ArreterRobot();
                robot.Demarrer(poste);
                robotVoulu = true;
                retour = "Miya s’est mise à jour automatiquement.";
            }
            finally { action = false; }
        }
        catch { /* Une synchronisation silencieuse ne perturbe jamais l’utilisation. */ }
        finally { syncMoteurEnCours = false; }
    }

    private async Task MettreAJour()
    {
        var disponible = await MisesAJour.Verifier();
        versionDisponible = disponible;
        if (disponible is null) { Alerter("Cette installation est à jour."); return; }
        if (!Confirmer("Installer Miya Desktop " + disponible.Version + " ? Miya va se fermer le temps de la mise à jour. Une mission en cours reprendra ensuite.")) return;
        var fichier = await MisesAJour.Telecharger(disponible);
        Program.RelancerRobotApresMiseAJour = robot.Actif;
        await ArreterRobot();
        Program.InstallateurEnAttente = fichier;
        sortie = true;
        Close();
    }

}
