import { fireEvent, render, screen } from '@testing-library/react-native';
import { IntlProvider } from 'use-intl';
import { messages } from '@allingo/i18n';
import type { QuestionPublic } from '@allingo/schemas';
import { mcqOf, QuestionView } from '../src/question-view';

const Q = {
  question_id: '00000000-0000-4000-8000-000000000001',
  question_version_id: '00000000-0000-4000-8000-000000000002',
  question_type: 'mcq_single',
  section_code: 'part5',
  group_key: null,
  order_no: 1,
  content: {
    type: 'mcq_single',
    stem: 'The report ______ by Friday.',
    options: [
      { key: 'A', text: 'submit' },
      { key: 'B', text: 'will be submitted' },
      { key: 'C', text: 'submitting' },
      { key: 'D', text: 'submits' },
    ],
  },
  media: [],
  passage: null,
} as unknown as QuestionPublic;

const wrap = (ui: React.ReactElement, locale: 'vi' | 'en' = 'vi') =>
  render(
    <IntlProvider locale={locale} messages={messages[locale]}>
      {ui}
    </IntlProvider>,
  );

describe('QuestionView (mcq_single)', () => {
  it('hiển thị đề + 4 lựa chọn dạng radio; bấm → onSelect; phản hồi đúng/sai theo ngôn ngữ', async () => {
    const onSelect = jest.fn();
    const { rerender } = await wrap(<QuestionView q={Q} selected={null} feedback={null} onSelect={onSelect} />);
    expect(screen.getByText('The report ______ by Friday.')).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    await fireEvent.press(screen.getByTestId('option-B'));
    expect(onSelect).toHaveBeenCalledWith('B');
    await rerender(
      <IntlProvider locale="vi" messages={messages.vi}>
        <QuestionView q={Q} selected="B" feedback={{ is_correct: true }} onSelect={onSelect} />
      </IntlProvider>,
    );
    expect(screen.getByText('Chính xác!')).toBeTruthy();
    expect(screen.getByTestId('option-B').props.accessibilityState).toMatchObject({ checked: true });
  });

  it('dạng chưa hỗ trợ → nhắc làm trên web; chú âm {chữ|đọc} rút về chữ gốc', async () => {
    await wrap(
      <QuestionView
        q={{ ...Q, content: { type: 'essay' } }}
        selected={null}
        feedback={null}
        onSelect={() => undefined}
      />,
      'en',
    );
    expect(screen.getByText('This question type is not in the app yet – please use the web.')).toBeTruthy();
    expect(
      mcqOf({ ...Q, content: { ...(Q.content as object), stem: '{漢字|かんじ}を書く' } })!
        .stem,
    ).toBe('漢字を書く');
  });
});
