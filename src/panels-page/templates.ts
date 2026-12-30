// Where a new panel starts from. Each is whole: it could go on the air as it is.
import type { PanelDoc, Words } from '../shared/panels'

const w = (pt: string, en: string): Words => ({ pt, en })
const thanks = (title: Words, body?: Words): PanelDoc['steps'][number] => ({ id: 'fim', title, ...(body ? { body } : {}) })

export const TEMPLATES: { name: string; about: string; panel: PanelDoc }[] = [
  {
    name: 'App no celular',
    about: 'Pra quem ainda não conectou um celular',
    panel: {
      id: 'app-celular', scene: 'praia', face: 'chat', place: 'corner', who: { phone: false, days: 1 }, again: 14,
      steps: [
        { id: 'tem', title: w('Já tem o Tucano no celular?', 'Got Tucano on your phone?'), body: w('Fale com os seus agentes e aprove o que eles pedem, de onde estiver.', 'Talk to your agents and approve what they ask, wherever you are.'), ask: { kind: 'choice', options: [{ id: 'sim', label: w('Já uso', 'I already use it'), go: 'fim' }, { id: 'iphone', label: w('Quero no iPhone', 'I want it on my iPhone'), go: 'iphone' }, { id: 'android', label: w('Quero no Android', 'I want it on Android'), go: 'android' }] } },
        { id: 'iphone', title: w('Aponte a câmera do iPhone', 'Point your iPhone’s camera here'), body: w('Ela abre o Tucano na App Store.', 'It opens Tucano in the App Store.'), ask: { kind: 'qr', url: 'https://apps.apple.com/app/id6832032314' }, buttons: [{ label: w('Já instalei, conectar', 'Installed, connect it'), do: 'screen', to: 'phone' }] },
        { id: 'android', title: w('O Android está em teste', 'Android is being tested'), body: w('Deixe o seu e-mail e a gente manda o convite.', 'Leave your email and we’ll send you the invite.'), ask: { kind: 'email' }, buttons: [{ label: w('Quero testar', 'I want to try it'), do: 'next', to: 'fim' }] },
        thanks(w('Combinado!', 'Great!'), w('A gente se vê no celular.', 'See you on your phone.'))
      ]
    }
  },
  {
    name: 'Beta do Android',
    about: 'Uma lista de e-mails pra testar',
    panel: {
      id: 'beta-android', scene: 'ipe', face: 'controller', place: 'corner', who: { days: 2 },
      steps: [
        { id: 'quer', title: w('Quer testar o app de Android antes de todo mundo?', 'Want to try the Android app before everyone else?'), body: w('São poucas vagas, e a sua opinião muda o app.', 'There are only a few places, and what you say changes the app.'), ask: { kind: 'choice', options: [{ id: 'sim', label: w('Quero testar', 'Count me in'), go: 'email' }, { id: 'iphone', label: w('Uso iPhone', 'I use an iPhone'), go: 'fim' }, { id: 'nao', label: w('Agora não', 'Not now'), go: 'end' }] } },
        { id: 'email', title: w('Pra onde vai o convite?', 'Where should the invite go?'), body: w('Use o e-mail da sua conta do Google Play.', 'Use the email of your Google Play account.'), ask: { kind: 'email' }, buttons: [{ label: w('Entrar na lista', 'Join the list'), do: 'next', to: 'fim' }] },
        thanks(w('Obrigado!', 'Thank you!'), w('Quando tiver novidade, você fica sabendo.', 'You’ll hear from us when there’s news.'))
      ]
    }
  },
  {
    name: 'Problema no computador',
    about: 'Só pra quem está vendo erros: oferece a nuvem',
    panel: {
      id: 'rodar-na-nuvem', scene: 'serra', face: 'cloud', place: 'center', who: { failing: true, surface: ['desktop'] }, first: true,
      steps: [
        { id: 'como', title: w('O Tucano está dando trabalho aqui?', 'Is Tucano giving you trouble here?'), body: w('As últimas respostas terminaram em erro neste computador.', 'The last replies ended in errors on this computer.'), ask: { kind: 'choice', options: [{ id: 'nuvem', label: w('Quero tentar na nuvem', 'I want to try the cloud'), go: 'nuvem' }, { id: 'ajuda', label: w('Prefiro arrumar aqui', 'I’d rather fix it here'), go: 'conta' }, { id: 'ok', label: w('Já resolvi', 'Already solved'), go: 'fim' }] } },
        { id: 'nuvem', title: w('Na nuvem, ele não depende do seu computador', 'In the cloud, it doesn’t depend on your computer'), ask: { kind: 'list', items: [w('Funciona com o notebook fechado', 'Works with your laptop closed'), w('Nada pra instalar', 'Nothing to install')] }, buttons: [{ label: w('Agora não', 'Not now'), do: 'close' }, { label: w('Ver os planos', 'See the plans'), do: 'open', to: 'https://tucano.sh/?utm_source=app&utm_medium=painel&utm_campaign=rodar-na-nuvem#precos' }] },
        { id: 'conta', title: w('O que está acontecendo?', 'What’s going on?'), ask: { kind: 'text', hint: w('Conte com as suas palavras', 'In your own words') }, buttons: [{ label: w('Enviar', 'Send'), do: 'next', to: 'fim' }] },
        thanks(w('Obrigado!', 'Thank you!'), w('A gente lê tudo que chega.', 'We read everything that comes in.'))
      ]
    }
  },
  {
    name: 'Estrela no GitHub',
    about: 'Logo depois que um agente termina bem',
    panel: {
      id: 'estrela', scene: 'own', face: 'star', place: 'corner', who: { sent: 3, happy: true }, again: 14,
      steps: [
        { id: 'pede', title: w('Tá gostando do Tucano?', 'Enjoying Tucano?'), body: w('Uma estrela no GitHub ajuda mais gente a encontrar a gente.', 'A star on GitHub helps more people find us.'), buttons: [{ label: w('Agora não', 'Not now'), do: 'close' }, { label: w('Dar uma estrela', 'Give a star'), do: 'open', to: 'https://github.com/eduwxyz/tucano' }] },
        thanks(w('Valeu demais!', 'Thank you so much!'))
      ]
    }
  },
  {
    name: 'Tucano Pro',
    about: 'Pra quem tem rotina no próprio computador',
    panel: {
      id: 'pro-rotinas', scene: 'cidade', face: 'cloud', place: 'corner', who: { surface: ['desktop'], routines: true, days: 2 }, again: 21,
      steps: [{ id: 'oferta', title: w('Rotina só roda com o computador ligado', 'Routines only run while your computer is on'), body: w('No Pro, o seu Tucano fica na nuvem e trabalha o dia todo, até com o notebook fechado.', 'On Pro, your Tucano lives in the cloud and works all day, even with your laptop closed.'), buttons: [{ label: w('Agora não', 'Not now'), do: 'close' }, { label: w('Conhecer o Pro', 'See Pro'), do: 'open', to: 'https://tucano.sh/?utm_source=app&utm_medium=painel&utm_campaign=pro-rotinas#precos' }] }]
    }
  },
  {
    name: 'O que está achando',
    about: 'Uma nota e um porquê',
    panel: {
      id: 'nota', scene: 'own', face: 'tuca', place: 'corner', who: { days: 7, sent: 20 },
      steps: [
        { id: 'nota', title: w('Quanto o Tucano está te ajudando?', 'How much is Tucano helping you?'), ask: { kind: 'rating', low: w('Quase nada', 'Hardly at all'), high: w('Muito', 'A lot') } },
        { id: 'porque', title: w('O que faria essa nota subir?', 'What would make that go up?'), ask: { kind: 'text', hint: w('Uma coisa só já ajuda', 'Even one thing helps') }, buttons: [{ label: w('Pular', 'Skip'), do: 'close' }, { label: w('Enviar', 'Send'), do: 'next' }] },
        thanks(w('Obrigado!', 'Thank you!'), w('A gente lê tudo que chega.', 'We read everything that comes in.'))
      ]
    }
  },
  {
    name: 'Em branco',
    about: 'Um aviso com um botão',
    panel: { id: 'novo-painel', scene: 'own', face: 'tuca', place: 'corner', who: {}, steps: [{ id: 'passo-1', title: {}, body: {}, buttons: [{ label: w('Entendi', 'Got it'), do: 'close' }] }] }
  }
]
