package com.bank.yaksok.medication.service;

import com.bank.yaksok.api.prescription.service.DrugNameVerifier;
import com.bank.yaksok.medication.dto.MedicationRequestDto;
import com.bank.yaksok.medication.dto.MedicationResponseDto;
import com.bank.yaksok.medication.entity.MedicationEntity;
import com.bank.yaksok.medication.repository.MedicationRepository;
import com.bank.yaksok.notification.repository.DoseLogRepository;
import com.bank.yaksok.user.entity.UserEntity;
import com.bank.yaksok.user.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalTime;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MedicationServiceTest {

    private final MedicationRepository medicationRepository = mock(MedicationRepository.class);
    private final UserRepository userRepository = mock(UserRepository.class);
    private final DrugNameVerifier drugNameVerifier = mock(DrugNameVerifier.class);
    private final DoseLogRepository doseLogRepository = mock(DoseLogRepository.class);
    private final MedicationService service =
            new MedicationService(medicationRepository, userRepository, drugNameVerifier, doseLogRepository);

    private void givenUserAndSave() {
        when(userRepository.findByEmail("a@a.com")).thenReturn(Optional.of(mock(UserEntity.class)));
        when(medicationRepository.save(any(MedicationEntity.class))).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void 필요시_약은_알림_시간_없이도_저장된다() {
        givenUserAndSave();

        MedicationResponseDto saved = service.register("a@a.com",
                new MedicationRequestDto("타이레놀정500mg", null, true, null, null));

        ArgumentCaptor<MedicationEntity> captor = ArgumentCaptor.forClass(MedicationEntity.class);
        verify(medicationRepository).save(captor.capture());
        assertNull(captor.getValue().getAlarmTime());
        assertNull(saved.alarmTime());
        assertEquals("타이레놀정500mg", saved.medicineName());
    }

    @Test
    void 알림_시간이_있으면_그대로_저장된다() {
        givenUserAndSave();

        MedicationResponseDto saved = service.register("a@a.com",
                new MedicationRequestDto("타이레놀정500mg", LocalTime.of(8, 0), true, null, null));

        assertEquals(LocalTime.of(8, 0), saved.alarmTime());
    }
}
